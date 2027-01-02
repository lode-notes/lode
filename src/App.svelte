<script lang="ts">
  import { flushSync, onMount, tick, untrack } from 'svelte';
  import { captureDestinationKey, captureDraftsKey, captureShortcutKey, loadCaptureDrafts, loadDirectCaptureShortcut,
    hasCaptureContent, readSharedCaptureFile, type MobileCaptureDraft, type SharedCapture } from './lib/mobile-capture';
  import { prefersReducedMotion } from 'svelte/motion';
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { emitTo, listen } from '@tauri-apps/api/event';
  import { captureWindowPrefix, captureWindowReply, captureWindowRequest, type CaptureWindowRequest, type CaptureWindowReply } from './lib/capture-window';
  import { confirm } from './lib/confirm-dialog';
  import { backupStorageKey, loadBackupSettings, shortensSnapshotRetention } from './lib/backup-settings';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowDownLeft from '@lucide/svelte/icons/arrow-down-left';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import ArrowDownWideNarrow from '@lucide/svelte/icons/arrow-down-wide-narrow';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Mic from '@lucide/svelte/icons/mic';
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import Cloud from '@lucide/svelte/icons/cloud';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import CodeXml from '@lucide/svelte/icons/code-xml';
  import Command from '@lucide/svelte/icons/command';
  import Compass from '@lucide/svelte/icons/compass';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Globe from '@lucide/svelte/icons/globe';
  import Copy from '@lucide/svelte/icons/copy';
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
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import List from '@lucide/svelte/icons/list';
  import Tag from '@lucide/svelte/icons/tag';
  import TerminalIcon from '@lucide/svelte/icons/terminal';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import Type from '@lucide/svelte/icons/type';
  import Save from '@lucide/svelte/icons/save';
  import Scissors from '@lucide/svelte/icons/scissors';
  import Settings from '@lucide/svelte/icons/settings';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Rows2 from '@lucide/svelte/icons/rows-2';
  import Grid2X2 from '@lucide/svelte/icons/grid-2x2';
  import Square from '@lucide/svelte/icons/square';
  import Plus from '@lucide/svelte/icons/plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import SquareSplitHorizontal from '@lucide/svelte/icons/square-split-horizontal';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import X from '@lucide/svelte/icons/x';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import type { AiScope, CommunityHostContext, CommunityPluginManifestV15, PasteContext, PluginAttachmentDestination, PluginEvent, PluginFileChange, PluginLayoutAction, PluginMenuSurface, PluginPermission, PluginSearchOptions, PluginVaultChange, PluginWorkspaceTree } from '@lode/plugin-sdk';
  import { PluginTransfers } from './lib/plugin-transfers';
  import { utf8Size } from './lib/text-cleanup';
  import { aiConnectionHost, hasLodeAiSearchAnswers, hasLodeAiUi, loadLodeAiUi, lodeAiMenu, lodeAiSearchAddon, mountLodeMcp, type McpRequest, type McpStatus } from './lib/plugin-ai';
  import Preview from './components/Preview.svelte';
  import ReadingTrail from './components/ReadingTrail.svelte';
  import RecoveryPreview from './components/RecoveryPreview.svelte';
  import SlidePresentation from './components/SlidePresentation.svelte';
  import GuidedTour from './components/GuidedTour.svelte';
  import DocsLink from './components/DocsLink.svelte';
  import Outline from './components/Outline.svelte';
  import NoteRelationships from './plugins/note-relationships/NoteRelationships.svelte';
  import RelationshipGraph from './plugins/note-relationships/RelationshipGraph.svelte';
  import ThemeSettings from './components/ThemeSettings.svelte';
  import CommandPalette from './components/CommandPalette.svelte';
  import ToolbarTooltip from './components/ToolbarTooltip.svelte';
  import CommandButtons from './components/CommandButtons.svelte';
  import ProjectLinkPicker from './components/ProjectLinkPicker.svelte';
  import NoteCover from './components/NoteCover.svelte';
  import ProjectPicker, { type ImportFile } from './components/ProjectPicker.svelte';
  import LooseFileViewer from './components/LooseFileViewer.svelte';
  import type { FilePickerState, ProjectDocument } from './components/LooseFileViewer.svelte';
  import lodeIcon from '../src-tauri/icons/32x32.png';
  import ContextMenu from './components/ContextMenu.svelte';
  import BookmarksPanel from './components/BookmarksPanel.svelte';
  import VaultSearch from './components/VaultSearch.svelte';
  import SearchEmbed from './components/SearchEmbed.svelte';
  import VaultChangeReview from './components/VaultChangeReview.svelte';
  import type { VaultChange } from './lib/vault-change';
  import AboutSettings from './components/AboutSettings.svelte';
  import AppUpdateSettings from './components/AppUpdateSettings.svelte';
  import AttachmentLocationSettings from './components/AttachmentLocationSettings.svelte';
  import DesktopTraySettings from './components/DesktopTraySettings.svelte';
  import EditorCaretSettings from './components/EditorCaretSettings.svelte';
  import EditorSettings from './components/EditorSettings.svelte';
  import FileTreeSettings from './components/FileTreeSettings.svelte';
  import LinkSettings from './components/LinkSettings.svelte';
  import MenuSettings from './components/MenuSettings.svelte';
  import NetworkSettings from './components/NetworkSettings.svelte';
  import NewNoteSettings from './components/NewNoteSettings.svelte';
  import PerformanceSettingsPanel from './components/PerformanceSettingsPanel.svelte';
  import { networkSettings } from './lib/network-settings.svelte';
  import BackupSettings from './components/BackupSettings.svelte';
  import ProjectBackupSettings from './components/ProjectBackupSettings.svelte';
  import LodeSyncSettings from './components/LodeSyncSettings.svelte';
  import { AccountPreferences, accountPreferencesInterval, accountPreferencesKey } from './lib/account-preferences.svelte';
  import MobileSyncProjects from './components/MobileSyncProjects.svelte';
  import SyncNoteConflict from './components/SyncNoteConflict.svelte';
  import { desktopNoteConflict, mobileNoteConflict } from './lib/sync-note-conflicts';
  import LayoutSettings from './components/LayoutSettings.svelte';
  import KeyboardSettingsPanel from './components/KeyboardSettings.svelte';
  import SettingsWindow, { isSettingsPage, type SettingsPage } from './components/SettingsWindow.svelte';
  import { revealSetting, type SettingsSearchResult } from './lib/settings-search';
  import { builtInSettingsSearch } from './lib/built-in-settings-search';
  import SettingsBackButton from './components/SettingsBackButton.svelte';
  import BuiltInPluginSettings from './components/BuiltInPluginSettings.svelte';
  import { builtInSettingsPrefix, journalKinds, journalLabels, loadBuiltInSettings } from './lib/built-in-settings';
  import PluginSettingsPage from './components/PluginSettingsPage.svelte';
  import CommunityPluginsPanel from './components/CommunityPlugins.svelte';
  import CommunityPanel from './components/CommunityPanel.svelte';
  import TemplateForm from './components/TemplateForm.svelte';
  import AddYamlForm from './components/AddYamlForm.svelte';
  import JournalCalendar from './components/JournalCalendar.svelte';
  import NoteTabs from './components/NoteTabs.svelte';
  import WindowControls from './components/WindowControls.svelte';
  import NoteAttachment from './components/NoteAttachment.svelte';
  import NoteProperties from './components/NoteProperties.svelte';
  import PdfImport from './components/PdfImport.svelte';
  import PdfProgressIndicator from './components/PdfProgress.svelte';
  import TagBrowser from './components/TagBrowser.svelte';
  import ResizeHandle from './components/ResizeHandle.svelte';
  import { canSetNoteCreationRule, commandActivityStorageKey, loadCommandActivity, loadNamedCommands, namedCommandsStorageKey, noteCreationRulePath, recordCommand, saveCommandActivity, saveNamedCommands, type NoteCreationRule } from './lib/commands';
  import type { CommandActivity, NamedCommand, PaletteEntry, PaletteNoteResults, PaletteScope, PaletteSearch, ProjectPaletteScope, ResultDestination, ResultFile, ResultLocation, ResultPreview } from './lib/commands';
  import { rankPaletteEntries } from './lib/commands';
  import type { SlashQuery } from './lib/slash-menu';
  import { contextLink, loadContextMenuMode, pointerContext, saveContextMenuMode, textFieldContextActions } from './lib/context-menu';
  import { dismissOnBackdrop } from './lib/dialog-backdrop';
  import { loadPerformanceSettings, normalizePerformanceSettings, savePerformanceSetting } from './lib/performance-settings';
  import type { PerformanceSetting, PerformanceSettings } from './lib/performance-settings';
  import type { ContextAction, ContextMenuItem, ContextMenuRequest } from './lib/context-menu';
  import { liveTableMenu } from './lib/live-table';
  import type { ExportLayout, ExportSource } from './lib/document-export';
  import { commandLabel } from './lib/command-labels.svelte';
  import { localizePluginLabel } from './lib/plugin-labels.svelte';
  import { interfaceLanguages, language, languagePreferenceKey, loadInterfaceLanguage, setInterfaceLanguage, systemLanguageOption, t } from './lib/i18n.svelte';
  import PrintOptions from './components/PrintOptions.svelte';
  import ExportOrder from './components/ExportOrder.svelte';
  import { defaultPrintSettings, printPageStyle, printSettingsError } from './lib/print-settings';
  import { loadCaretPreferences, saveCaretPreferences } from './lib/editor-caret';
  import type { CaretPreferences } from './lib/editor-caret';
  import { bookmarkId, bookmarkLabel, bookmarksStorageKey, importObsidianBookmarks, loadBookmarks, maxObsidianBookmarksBytes, moveBookmarkEntry, normalizeBookmarks, obsidianBookmarksPath, saveBookmarks } from './lib/bookmarks';
  import type { Bookmark, BookmarkDrop, BookmarkEntry, BookmarkGroup, BookmarkTarget, SearchBookmark } from './lib/bookmarks';
  import { launchDetachedNote, launchProjectWindow, readWindowTransfer, reportWindowTransfer, windowTransferToken } from './lib/detached-note';
  import { detailsTabs, dockOrder, dockWidths, editorWidths, explorerTabs, layoutPresets, layoutWithPreset, loadLayout, noteViews, readingWidths, saveLayout, sideLimits, splitLimits } from './lib/layout';
  import type { Layout, LayoutPreset, NoteView, Panel, ReadingWidth } from './lib/layout';
  import { builtInPanelButtons, commandButtonLabel, type BuiltInPanelButton, type CommandButton, type PanelButtonLocation } from './lib/panel-buttons';
  import { canBindCommand, changeShortcut, eventChord, keyboardPlatform, keyboardStorageKey, loadKeyboard, paneArrowShortcuts, paneNumberShortcuts, saveKeyboard, shortcutCatalog, shortcutLabel, shortcutMap } from './lib/keyboard';
  import { installVimMappings } from './lib/vim-keys';
  import { markdownActions } from './lib/editor-commands';
  import { loadOrderedListSettings, orderedListPattern, orderedListStorageKey, saveOrderedListSettings } from './lib/ordered-list-style';
  import { imageAlignmentAt, imageAlignmentKey, loadImageAlignment, type ImageAlignment } from './lib/image-alignment';
  import type { OrderedListMarker } from './lib/ordered-list-style';
  import { loadMarkdownFormatOptions, saveMarkdownFormatOptions, type MarkdownFormatOptions } from './lib/markdown-format-options';
  import { tableCommandLabels } from './lib/markdown-tables';
  import type { CommandShortcut, KeyboardSettings } from './lib/keyboard';
  import { closeTab, closeTabs, cycleTab, notePane, openTab, openTabInPanes, openTabLimit, pinTab, pruneTabs, reorderTab, replaceActiveTab, retargetTabList, retargetTabs, stepTab, toggleRecentTab, transferTab } from './lib/note-tabs';
  import type { NotePane, NoteTab } from './lib/note-tabs';
  import { loadSavedWorkspaces, readProjectTabs, rememberProjectTabs, restoreWorkspace, writeSavedWorkspaces } from './lib/saved-workspaces';
  import type { SavedWorkspace } from './lib/saved-workspaces';
  import { autoCloseMarkdownKey, closeToTrayStorageKey, decodeSettings, decodeTheme, encodeSettings, encodeTheme, exportSettingsFile, importSettingsFile, minimizeToTrayStorageKey, namePastedImagesKey, pasteOptionsStorageKey, previewTablePastesKey, storeImportedTheme, storeSettings } from './lib/settings-transfer';
  import type { SettingsFileKind, SettingsSnapshot } from './lib/settings-transfer';
  import VaultTree from './components/VaultTree.svelte';
  import FolderPreviews from './components/FolderPreviews.svelte';
  import ProjectPathBar from './components/ProjectPathBar.svelte';
  import ProjectIconPicker from './components/ProjectIconPicker.svelte';
  import EmojiPicker from './components/EmojiPicker.svelte';
  import PluginSuggestionPicker from './components/PluginSuggestionPicker.svelte';
  import type { PluginActionContext, PluginCleanup, PluginContextMenuSurface, PluginCustomModal, PluginJson,
    PluginMount, PluginPaneState, PluginSuggestionOptions, PluginWindowFileOptions, TrustedPluginContextV15 } from '@lode/plugin-sdk';
  import { Workspace, editorText, message, pluginBase64, quickCapturePath } from './lib/workspace.svelte';
  import { pluginLinkPositions, pluginSearchOptions } from './lib/plugin-vault';
  import type { NoteAudit } from './lib/workspace.svelte';
  import { attachmentFolder, attachmentInput, mediaKind, transferAttachments } from './lib/attachments';
  import type { AttachmentInput, AttachmentLocation } from './lib/attachments';
  import type { AttachmentReport } from './lib/attachment-inspector';
  import { importPdfFile, isPdfFile, noPdfText, pdfImportDetails } from './lib/pdf-file';
  import type { PdfImportDetails } from './lib/pdf-file';
  import { pdfDestination } from './lib/pdf-highlight';
  import { mediaTimeDestination } from './lib/media-time';
  import type { PdfDestination } from './lib/pdf-highlight';
  import { installOcr, ocrCore, ocrModel, removeLegacyFastOcr, removeOcrDownloads } from './lib/ocr-assets';
  import { loadPdfOcr, ocrLanguages, savePdfOcr } from './lib/ocr-settings';
  import type { ManagedOcr, OcrLanguage, PdfOcrOptions } from './lib/ocr-settings';
  import type { PdfProgress } from './lib/pdf-file';
  import { recordAudio } from './lib/audio-recording';
  import { enterTemporaryFullscreen } from './lib/temporary-fullscreen';
  import type { AudioRecording } from './lib/audio-recording';
  import type { NoteDocument } from './lib/workspace.svelte';
  import type { Text } from '@codemirror/state';
  import type { ViewUpdate } from '@codemirror/view';
  import { markdownSnapshot } from './lib/editor-text';
  import type { MergePlacement, MergePreview, NoteRange } from './lib/note-composition';
  import type { RecoveryItem } from './lib/recovery';
  import { externalUrl, fileName, isBase, isCanvas, isMarkdown, linkFragment, LinkResolver, newFolderPath, newNotePath, noteTitle, parentPath, pathInFolder, projectFileDestination, projectLinkTarget, renameAttachmentPath, safeRelative, validProjectLinkName } from './lib/paths';
  import type { VaultLink } from './lib/paths';
  import { folderLinkTarget, folderWikiLink } from './lib/paths';
  import { encodePath, markdownFileLink } from './lib/markdown-file-link';
  import { loadProjectLinkAliases, resolveLinkedProject, resolveLinkedProjectNote, saveProjectLinkAlias } from './lib/project-links';
  import type { VaultEntry } from './lib/vault';
  import type { SearchDocument, SearchMatch } from './lib/vault-search';
  import type { ProjectSearchHit } from './lib/all-projects-search';
  import type { TextReplacement } from './lib/find-replace';
  import { VaultSearchClient } from './lib/search-client';
  import { literalPattern, mayReferenceSavedSearch, quoteSearchTerm } from './lib/search-query';
  import type { SearchEmbedContext, SearchTab } from './lib/search-embed';
  import type { BaseEmbedContext } from './lib/base-embed';
  import { DesktopVault, imageType, isPdf, trashFolder } from './lib/vault';
  import { supportsExternalAttachment } from './lib/external-attachments';
  import { decodeProjectSettings, encodeProjectSettings, projectAppearance, projectSettingsPath, projectTree, type ProjectSettings } from './lib/project-settings';
  import { loadLinkSettings } from './lib/link-settings';
  import { loadNewNoteFrontmatter } from './lib/new-note-frontmatter';
  import { watchProject } from './lib/project-watch';
  import { addNoteMetadata, copyNoteProperties, frontmatter, noteCover, readStructuredFrontmatter, updateStructuredFrontmatter, writeNoteCover } from './lib/frontmatter';
  import type { NoteCoverPosition } from './lib/frontmatter';
  import { favoriteVaultsStorageKey, folderContains, folderNoteFilePath, forgetVault, indexFolderNotes, loadFavoriteVaults, loadRecentVaults, loadTreePreferences, planPatternRename, planRelocation, projectArchiveFolder, recentVaultsStorageKey, RelocationError, rememberVault, retargetFolderSorting, selectionRoots, sortTreeChildren, storedTreeVaults, toggleFavoriteVault, writeTreePreferences } from './lib/vault-organization';
  import type { AttachmentCheckInterval, FolderSort, TreePreferences, TreeSort } from './lib/vault-organization';
  import { frontmatterIcon, loadProjectIcons, projectIconKey, resolveProjectIcon, saveProjectIcons } from './lib/project-icons';
  import type { IconAssignment } from './lib/project-icons';
  import { expandTemplate, folderTemplatePath, renderTemplate, slashTemplate, templateFields, templateFolderPath, templatePaths, type RenderedTemplate } from './lib/templates';
  import { journalNote, journalNoteDate, parseJournalDate, shiftDay, shiftJournalDate } from './lib/journal';
  import type { JournalKind } from './lib/journal';
  import { cleanPaste, dailyNote } from './plugins';
  import { CommunityPlugins, communityAfterHook, communityGrantCheck, communityProjectStorage, platformPluginPermissions, supportsPluginApi, supportsPluginPlatform } from './plugins/community.svelte';
  import type { CheckedCommunityHost, InstalledPlugin } from './plugins/community.svelte';
  import { TrustedPlugins, pluginProtocolUrl } from './plugins/trusted.svelte';
  import type { MeasurePluginCallback } from './plugins/performance';
  import { pluginGlobalUrl, type PluginExternalRequest } from './lib/plugin-platform';
  import { officialExportAccess } from './lib/plugin-export';
  import TrustedPluginMount from './components/TrustedPluginMount.svelte';
  import { pickPluginMount, readPluginFile, resumablePluginTransfers, watchPluginFiles } from './lib/plugin-native-files';
  import { pluginConversion } from './lib/plugin-conversion';
  import { pluginProjectFiles } from './lib/plugin-project-files';
  import { withPluginSignal } from './lib/plugin-signal';
  import { emptyMarkdownSerializers, emptyMarkdownSyntax, isPluginBlockRule, legacyKanbanBoardName, planningBoardName, setMarkdownSerializers, setMarkdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from './lib/plugin-markdown';
  import type { MarkdownSyntaxRule } from './lib/plugin-markdown';
  import { pluginJobs } from './lib/plugin-jobs';
  import { pluginGraphPage, queryPluginBase } from './lib/plugin-data-views';
  import { adjacentPane, pluginLayoutGrid, pluginPaneLimit, removePluginPane, splitPluginPane } from './lib/plugin-layout';
  import type { PluginEditorHooks } from './lib/plugin-editor';
  import type { PluginMarkdownRenderer } from './lib/plugin-render';
  import { loadWordLookupSettings, saveWordLookupSettings, selectedLookupWord, wikipediaSearchTerm, type LookupQuery } from './plugins/word-lookup';
  import { DictionaryLibrary } from './plugins/word-lookup/library.svelte';
  import LookupPopover from './plugins/word-lookup/LookupPopover.svelte';
  import WikipediaLookup from './plugins/word-lookup/WikipediaLookup.svelte';
  import WordLookup from './plugins/word-lookup/WordLookup.svelte';
  import WordLookupSettings from './plugins/word-lookup/WordLookupSettings.svelte';
  import { visualWorkspaceAccess } from './lib/plugin-visual-workspace';
  import type { VisualWorkspaceAccess } from './lib/plugin-visual-workspace';
  import type { CanvasEmbedContext } from './lib/canvas-embeds';
  import { compatible, fieldValue, inlinePropertyExample, inlinePropertySerializers, inlinePropertySyntax, setFieldValue } from './plugins/inline-properties/fields';
  import { mountInlineProperties } from './plugins/inline-properties/render';
  import type { InlinePropertyHost } from './plugins/inline-properties/render';
  import { RelationshipIndex } from './plugins/note-relationships/graph';
  import { addRelationship, type EditableRelationship } from './plugins/note-relationships/edit';
  import { projectGitAccess, projectGitId, readGitBranches, watchGitChanges, type GitFileChange, type GitSyncState, type ProjectGitAccess } from './lib/plugin-project-git';
  import { focusedMarkdownBlock, headingId, noteAttachmentReferences, noteBlockAt, noteFragment, noteOutline, selectedNoteListItems, shiftSectionHeadingLevels } from './lib/markdown';
  import { taskMarkerChange } from './lib/markdown-tasks';
  import { contentsChange, dateFormatsKey, defaultDateFormats, footnoteDestination, loadDateFormats, namedFootnoteEdits, projectLinkMarkdown } from './lib/note-insertions';
  import { footnotePromptKey, loadNewFootnotePlacement, newFootnotePlacementKey } from './lib/footnote-placement';
  import { formatLocalDate } from './lib/local-date';
  import type { DateInsertion, ProjectLinkChoice } from './lib/note-insertions';
  import { moveSection } from './lib/outline';
  import { selectionEditCommands } from './lib/selection-transforms';
  import type { HeadingJump, Section } from './lib/outline';
  import type { NoteOccurrence, OutgoingOccurrence } from './lib/note-links';
  import { applyTheme, colorValue, headingColorKey, isHexColor, loadTheme, migrateBundledThemes, saveTheme, switchThemeMode, themeStorageKey } from './lib/theme';
  import type { AppearanceSection } from './lib/theme';
  import { styleSettingsSource } from './lib/style-settings';
  import type { ThemeDefaults, ThemePreferences } from './lib/theme';
  import { StyleManager } from './lib/style-manager.svelte';
  import { backgroundNoteLength } from './lib/note-analysis-client';
  import type { NoteAnalysisClient } from './lib/note-analysis-client';
  import { readingWordsPerMinute, selectionCounts, writingMetrics } from './lib/writing-metrics';
  import { tagKey, tagName } from './lib/note-tags';
  import type { TagScope } from './lib/note-tags';
  import { loadTagColors, moveTagColors, planTagMoves, saveTagColors, type TagColor } from './lib/tag-browser';
  import { tagSchemaExample } from './lib/tag-schemas';
  import { firstSampleNote, hasSavedSampleNotes, loadSampleProject, loadSampleProjectRoot, sampleNoteStoragePrefix, sampleProjectRootKey, sampleProjectStorageKey } from './lib/sample';
  import { androidApp, closeMobileProjectZipPreview, listMobileProjects, mobileApp, mobileProject, previewMobileProjectZip, printMobileDocument } from './lib/mobile';
  import { listMobileSyncProjects, mobileQueuedEdits, mobileSyncProjectName, refreshMobileSyncProjectNames, startMobileSync, syncedNoteLimit, type MobileDeviceExport, type MobileSyncProject, type MobileSyncProgress } from './lib/mobile-sync';
  import { MobileSyncVault } from './lib/mobile-sync-vault';
  import LodeSyncCloudExport from './components/LodeSyncCloudExport.svelte';
  import { syncActivityStatus, syncSignInLabel, type SyncAccess, type SyncRound } from './lib/sync-activity';
  import { syncRealtime } from './lib/sync-realtime';

  const desktop = isTauri();
  const desktopWindow = desktop && !mobileApp;
  const editLockKey = 'lode.mobile-edit-lock.v1';
  let editLocked = $state(mobileApp && loadEnabledPreference(editLockKey));
  const systemPdfViewerKey = 'lode.pdf.use-system-viewer';
  let systemPdfViewer = $state(loadEnabledPreference(systemPdfViewerKey));
  const webClipperGuide = '/import-export/web-clipper/';
  const terminalAvailable = desktopWindow && !getCurrentWindow().label.startsWith('note-');
  const terminalPluginId = 'lode-tools.terminal';
  const audioRecordingAvailable = desktopWindow || (mobileApp && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');
  const detachedToken = windowTransferToken(location.hash, 'detached');
  const projectToken = windowTransferToken(location.hash, 'project');
  const newWorkspace = desktopWindow && getCurrentWindow().label.startsWith('project-new-');
  const secondaryWorkspace = !!projectToken || newWorkspace;
  const showSync = desktop && (!desktopWindow || !getCurrentWindow().label.startsWith('note-'));
  const windowsDesktop = desktop && /Win/.test(navigator.platform);
  let customWindowFrame = $state(false);
  let syncBeta = $state<boolean>();
  let syncIssue = $state('');
  let desktopSyncRound = $state.raw<SyncRound>();
  let desktopSyncAccess = $state<SyncAccess>();
  let syncHistoryPath = $state<string>();
  let conflictReview = $state.raw<ReturnType<typeof desktopNoteConflict>>();
  let resolvingConflict = $state(false);
  const desktopSyncStatus = $derived(desktopSyncRound?.activity
    ? syncActivityStatus(desktopSyncRound.activity, { more: desktopSyncRound.more, issue: syncIssue, access: desktopSyncAccess }) : undefined);
  const desktopSyncLabel = $derived(desktopSyncRound?.signInRequired ? syncSignInLabel : desktopSyncStatus?.label);
  let mobileSyncIssue = $state('');
  let mobileSyncProgress = $state.raw<MobileSyncProgress[]>([]);
  let mobileSyncGeneration = $state(0);
  let mobileSyncRecovered = $state(0);
  let mobileSyncEditing = $state(false);
  let mobileSyncWorking = $state(false);
  let mobileSyncedProjects = $state.raw<MobileSyncProject[]>([]);
  let wakeMobileSync = () => {};
  let wakeDesktopSync = () => {};
  const modKey = keyboardPlatform === 'mac' ? '⌘' : 'Ctrl+';
  const defaultShortcuts = shortcutMap();
  const builtInShortcuts = new Set<string>(shortcutCatalog.map(({ id }) => id));
  const noteScrollActions = [
    { id: 'note-page-down', title: 'Scroll note down a page' }, { id: 'note-page-up', title: 'Scroll note up a page' },
    { id: 'note-top', title: 'Scroll to top of note' }, { id: 'note-bottom', title: 'Scroll to bottom of note' },
  ] as const;
  type NoteScrollAction = (typeof noteScrollActions)[number]['id'];
  const countFormat = new Intl.NumberFormat();
  const shortSaveTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fullSaveTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' });
  const guidedTourKey = 'lode.guided-tour.v1';
  const autoCheckAppUpdatesKey = 'lode.auto-check-app-updates.v1';
  const autoInstallAppUpdatesKey = 'lode.auto-install-app-updates.v1';
  const lastAppUpdateCheckKey = 'lode.last-app-update-check.v1';
  const appUpdateCheckInterval = 24 * 60 * 60 * 1000;
  let autoCheckAppUpdates = $state(loadEnabledPreference(autoCheckAppUpdatesKey));
  let autoInstallAppUpdates = $state(loadEnabledPreference(autoInstallAppUpdatesKey));
  type AppUpdateStatus = { supported: boolean; tag: string | null; downloaded: boolean; canRestart: boolean; manual: boolean };
  type AppUpdateCheckSource = 'manual' | 'scheduled' | 'enable-auto-install';
  type AppUpdateResult = { tag: string | null; downloaded?: boolean; manual?: boolean };
  let appUpdaterAvailable = $state<boolean | undefined>(undefined);
  let lastAppUpdateCheck = 0;
  let appUpdateCheck = $state<AppUpdateCheckSource>();
  let downloadingAppUpdate = $state(false);
  let appUpdateResult = $state<AppUpdateResult>();
  let appUpdateError = $state('');
  let autoInstallFailed = false;
  const markdownLintKey = 'lode.markdown-lint.v1';
  const rememberFoldedSectionsKey = 'lode.remember-folded-sections.v1';
  const cleanPasteKey = 'lode.clean-paste.v1';
  let closeToTray = $state(loadEnabledPreference(closeToTrayStorageKey));
  let minimizeToTray = $state(loadEnabledPreference(minimizeToTrayStorageKey));
  let trayReady = $state(false);
  const writingDefaults = new AccountPreferences();
  let deviceMarkdownLint = $state(loadEnabledPreference(markdownLintKey));
  const markdownLint = $derived(writingDefaults.markdownLint ?? deviceMarkdownLint);
  let rememberFoldedSections = $state(loadEnabledPreference(rememberFoldedSectionsKey, true));
  let markdownFormatOptions = $state.raw(loadMarkdownFormatOptions());
  let orderedLists = $state.raw(loadOrderedListSettings());
  let imageAlignment = $state(loadImageAlignment());
  $effect(() => { document.documentElement.dataset.imageAlignmentDefault = imageAlignment; });
  const listPattern = $derived(orderedListPattern(orderedLists));
  const model = new Workspace();
  let sampleProjectRoot = $state(loadSampleProjectRoot());
  let searchWorkerStarted = $state(false);
  const searchClient = new VaultSearchClient(() => { searchWorkerStarted = true; });
  $effect(() => {
    if (searchWorkerStarted) searchClient.updateCorpus(model.searchCorpusSnapshot);
  });
  let attachmentSearchProject = $state.raw<typeof model.vault>();
  let attachmentIndexing: Promise<void> | undefined;
  const paneIndices = Array.from({ length: pluginPaneLimit }, (_, index) => index);
  const searchEmbeds: SearchEmbedContext[] = paneIndices.map((pane) => ({
    client: searchClient,
    corpus: () => model.searchCorpusSnapshot,
    indexAttachments: () => { attachmentSearchProject = model.vault; },
    excludedFolders: () => treePreferences.hidden,
    savedSearches: () => savedProjectSearches,
    notes: () => model.notes,
    open: (path, match) => openSearchResult(path, match, pane),
    showSearch: (query) => { vaultSearchMatchCase = false; void showVaultSearch(query); },
    openTab: (query, blocks, origin) => { void openSearchTab({ query, blocks, origin, matchCase: false }, pane); },
  }));
  const baseEmbeds: BaseEmbedContext[] = paneIndices.map((pane) => ({
    model, open: (path, view) => openFileAtFragment(path, view ?? '', pane),
    get liveViews() { return trustedPlugins.baseViews; },
    get functions() { return trustedPlugins.baseFunctions; },
  }));
  const canvasNavigation: Omit<CanvasEmbedContext, 'mount'>[] = paneIndices.map((pane) => ({ open: (path, fragment) => openFileAtFragment(path, fragment ?? '', pane),
    navigate: (link) => navigate(link, pane),
  }));
  const community = new CommunityPlugins();
  const trustedPlugins = new TrustedPlugins((id, error) => community.record(id, 'error', error), (request, plugin) => {
    const values = { plugin: plugin.manifest.name, action: request.action };
    return confirm(request.type === 'cli'
      ? t('Allow {plugin} to handle the command-line request “{action}” in this project?', values)
      : t('Allow {plugin} to handle the system link “{action}” in this project?', values),
      { title: t('Run plugin hook'), kind: 'warning', okLabel: t('Run hook'), cancelLabel: t('Cancel') });
  }, community.performance);
  const canvasViewer = $derived(trustedPlugins.canvasViewers[0]);
  const canvasEmbeds = $derived(canvasViewer && canvasNavigation.map((navigation) => ({ ...navigation, mount: canvasViewer.mount })));
  const trustedMarkdown = $derived.by((): import('./lib/markdown-hydration').MarkdownPreviewOptions['trustedMarkdown'] => {
    const legacy = trustedPlugins.markdown.length > 0;
    const scoped = trustedPlugins.markdownHooks.length > 0;
    return {
      legacy: legacy ? (surface, root, path, signal) => trustedPlugins.renderMarkdown(surface, root, path, signal) : undefined,
      scoped: (root, context) => {
        mountInlineProperties(root, context, inlinePropertyHost);
        if (scoped) trustedPlugins.renderMarkdownScope(root, context);
      },
    };
  });
  const inlinePropertyHost: InlinePropertyHost = {
    resolve(origin, target) {
      const path = target.note ? model.resolver.resolve(origin, { target: target.note, wiki: true }) : origin;
      return path && isMarkdown(path) ? path : undefined;
    },
    snapshot: (path) => ({ source: model.currentNoteSource(path), disabled: model.busy || model.documents.get(path)?.outsideVersion !== undefined }),
    observe: (path, update) => $effect.root(() => {
      $effect(() => {
        const snapshot = { source: model.noteSourceSnapshot(path), disabled: model.busy || model.documents.get(path)?.outsideVersion !== undefined };
        untrack(() => update(snapshot));
      });
    }),
    async write(path, field, expected, value) {
      const document = model.documents.get(path);
      const { source, disabled } = inlinePropertyHost.snapshot(path);
      if (disabled || source === undefined) throw new Error(t('The target note cannot be edited right now.'));
      const data = readStructuredFrontmatter(source);
      const current = fieldValue(data, field.target.keys);
      if (current !== expected || !compatible(field, current)) throw new Error(t('The property changed. Try again with the current value.'));
      const nextData = setFieldValue(data, field.target.keys, value);
      if (!document) return model.editStoredFrontmatter(path, source, nextData);
      applyNoteFrontmatter(document, source, updateStructuredFrontmatter(source, nextData));
    },
  };
  let trustedLayout = $state.raw<PluginWorkspaceTree>();
  const trustedGrid = $derived(trustedLayout && pluginLayoutGrid(trustedLayout));
  const fourPaneTree: PluginWorkspaceTree = {
    direction: 'vertical',
    first: { direction: 'horizontal', first: { pane: 0 }, second: { pane: 1 } },
    second: { direction: 'horizontal', first: { pane: 2 }, second: { pane: 3 } },
  };
  const fourPaneGrid = pluginLayoutGrid(fourPaneTree);
  const paneLayouts = $derived([
    { id: 'single', label: t('1 pane'), icon: Square },
    { id: 'columns', label: t('2 panes side by side'), icon: Columns2 },
    { id: 'rows', label: t('2 panes top and bottom'), icon: Rows2 },
    { id: 'grid', label: t('4 panes'), icon: Grid2X2 },
  ] as const);
  type PaneLayout = typeof paneLayouts[number]['id'];
  const pluginTransfers = new PluginTransfers();
  const readPreviewNote = $derived.by(() => {
    model.blockEmbedRevision;
    const vault = model.vault;
    const drafts = new Map([...model.documents].map(([path, document]) => [path, document.draftSnapshot]));
    return (path: string) => drafts.get(path) ?? model.previewNote(path, vault);
  });
  const readLivePreviewNote = $derived.by(() => {
    const vault = model.vault;
    return (path: string) => model.previewNote(path, vault);
  });
  const livePreviewNoteSource = (path: string) => model.noteSourceSnapshot(path);
  const saveBlockEmbed = $derived.by((): import('./lib/block-embed-editor').SaveBlockEmbed => {
    const vault = model.vault;
    return (path, id, expected, markdown) => model.saveBlockEmbed(vault, path, id, expected, markdown);
  });
  let editorModule: Promise<typeof import('./components/Editor.svelte')> | undefined;
  function loadEditor() {
    return editorModule ??= import('./components/Editor.svelte').catch((error) => {
      editorModule = undefined;
      throw error;
    });
  }
  const renderLargePreview = (source: string, interactiveTasks: boolean, signal: AbortSignal, pattern?: readonly OrderedListMarker[]) =>
    model.noteAnalysis.render(source, interactiveTasks, signal, pattern);
  const analyzeFootnotes: NoteAnalysisClient['footnotes'] = (source, rules) => model.noteAnalysis.footnotes(source, rules);
  const loadMarkdownFormatting = () => import('./components/MarkdownFormatting.svelte');
  const loadBaseFile = () => import('./components/BaseFile.svelte');
  const loadNoteLinks = () => import('./components/NoteLinks.svelte');
  const loadNoteAttachments = () => import('./components/NoteAttachments.svelte');
  const loadLocalGraph = () => import('./components/LocalGraph.svelte');
  const loadLinkHoverPreview = () => import('./components/LinkHoverPreview.svelte');
  type Editor = ReturnType<typeof import('./components/Editor.svelte').default>;
  type BlockFocus = { document: NoteDocument; from: number; id?: string; source: string };
  type NoteInsertionTarget = NonNullable<ReturnType<Editor['sourceSelection']>> & { editor: Editor; path: string; vault: typeof model.vault };
  let nextPaneId = 0;
  class PaneUI {
    readonly id: string;
    readonly workspaceId = String(nextPaneId++);
    heading = $state<HeadingJump>();
    slidingNotes = $state(false);
    attachmentMatch = $state.raw<SearchMatch>();
    pluginDestination = $state.raw<PluginAttachmentDestination>();
    pdfLink = $state.raw<PdfDestination>();
    mediaTime = $state.raw<ReturnType<typeof mediaTimeDestination>>();
    baseView = $state.raw<{ name: string }>();
    cursor = $state(0);
    editorSelection = $state.raw<ReturnType<typeof selectionCounts>>();
    previewSelection = $state.raw<ReturnType<typeof selectionCounts>>();
    editor = $state.raw<Editor>();
    blockFocus = $state.raw<BlockFocus>();
    constructor(id: string) { this.id = id; }
    reset() {
      this.heading = undefined;
      this.blockFocus = undefined;
      this.attachmentMatch = undefined;
      this.pluginDestination = undefined;
      this.pdfLink = undefined;
      this.mediaTime = undefined;
      this.baseView = undefined;
      this.cursor = 0;
      this.editorSelection = this.previewSelection = undefined;
    }
  }
  let paneUI = $state.raw(paneIndices.map((index) => new PaneUI(`note-pane-${index}`)));
  let readingFind = $state.raw<{ ui: PaneUI; path: string }>();
  const loadPaste = () => import('./lib/paste');
  const views = $derived([
    { id: 'live', title: t('Live Preview'), icon: PenLine },
    { id: 'source', title: t('Source'), icon: CodeXml },
    { id: 'split', title: t('Split'), icon: SquareSplitHorizontal },
    { id: 'read', title: t('Read'), icon: BookOpen },
  ] as const);

  const modalTitles = $derived({
    new: t('New note'), 'linked-note': t('Create linked note'), rename: t('Rename note'),
    'rename-attachment': t('Rename attachment'), move: t('Move files'), 'format-markdown': t('Format Markdown'),
    'new-folder': t('New folder'), 'rename-folder': t('Rename folder'), duplicate: t('Duplicate note'),
    'recent-vaults': t('Open project'), paste: t('Paste Lab'), 'import-pdf': t('Import PDF'),
    'heading-color': t('Heading color'), recovery: t('File Recovery'), compare: t('Compare versions'),
    workspaces: t('Workspaces'), export: t('Print and export'), properties: t('Note properties'),
    'add-alias': t('Add alias'), 'add-tag': t('Add tag'), 'rename-tag': t('Rename tag'), 'move-tags': t('Move tags'),
    'insert-template': t('Insert template'), 'new-template': t('Create template'),
    'note-from-template': t('New note from template'), 'daily-template': t('Create daily note'),
    'extract-note': t('Extract to a new note'), 'merge-notes': t('Merge notes'),
  });
  const explorerLabels = $derived({ files: t('Files'), search: t('Search'), bookmarks: t('Bookmarks'), tags: t('Tags') });
  const explorerIcons = { files: FolderOpen, search: Search, bookmarks: BookmarkIcon, tags: Tag };
  const treeSortLabels = $derived({
  'name-asc': t("Name A–Z"),
  'name-desc': t("Name Z–A"),
  'folders-first': t("Folders first"),
  'modified-desc': t("Last edited (newest)"),
  'modified-asc': t("Last edited (oldest)"),
  'created-desc': t("Date created (newest)"),
  'created-asc': t("Date created (oldest)"),
  type: t("File type"),
} satisfies Record<TreeSort, string>);
  const detailsViews = $derived({
    outline: { label: t("Outline"), icon: ListTree, command: 'outline' },
    backlinks: { label: t("Backlinks"), icon: ArrowDownLeft, command: 'backlinks' },
    outgoing: { label: t("Outgoing"), icon: ArrowUpRight, command: 'outgoing-links' },
    relationships: { label: t("Relations"), icon: Network, command: 'note-relationships' },
    attachments: { label: t("Attachments"), icon: Paperclip, command: 'note-attachments' },
    lookup: { label: t("Lookup"), icon: BookOpen, command: 'word-lookup' },
    calendar: { label: t("Journal calendar"), icon: CalendarDays, command: 'journal-calendar-sidebar' },
  });
  const projectModalTitles = $derived({
    'find-replace': t('Find and Replace'), 'insert-block-query': t('Insert block query'),
    'compare-notes': t('Compare notes'), 'compare-recovery': t('Compare with recovery snapshot'),
    'project-trash': t('Lode Trash'), 'rename-pattern': t('Rename files by pattern'),
    'sync-note-conflict': t('Resolve conflict'),
    'archive-files': t('Archive files'), 'project-health': t('Project health check'),
    'file-info': t('File Info'), 'largest-attachments': t('Largest Attachments'), 'attachment-gallery': t('Attachment Gallery'),
    'project-writing-stats': t('Project writing statistics'), 'project-link-alias': t('Set project link alias'),
    'journal-date': t('Open journal note by date'), 'append-note': t('Append to a note'), 'new-folder-note': t('Create folder note'),
    'named-template': t('Insert template'), 'selection-template': t('Save selection as template'),
    'name-command': t('Name palette command'),
  });
  type BatchFileModal = 'move' | 'rename-pattern' | 'archive-files';
  type Modal = 'palette' | 'command-buttons' | 'capture' | 'journal-calendar' | 'note-feed' | 'community-panel' | 'attachment-inspector' | 'new-base' | 'add-yaml' | 'vault-properties' | 'terminal' | 'repair-vault-links' | 'consolidate-attachments' | 'insertion-date-formats' | 'insert-footnote' | 'insert-project-link' | 'insert-attachment' | 'set-note-cover' | 'insert-emoji' | 'transfer-note-selection' | 'project-icon' | 'local-mcp' | SettingsPage | keyof typeof modalTitles | keyof typeof projectModalTitles;
  type SettingsLocation = { page: SettingsPage; triggerId?: string; scrollTop: number };
  let layout = $state.raw(loadLayout());
  let temporaryDetailsTab = $state<Layout['detailsTab']>();
  let commandButtonLocation = $state<PanelButtonLocation>('header');
  let focusMode = $state.raw<{ drawer?: Panel; localGraphOpen: boolean }>();
  let distractionFree = $state(false);
  let distractionFullscreen: ReturnType<typeof enterTemporaryFullscreen> | undefined;
  let distractionBrowserFullscreen = false;
  let panes = $state.raw([notePane(model.sampleStartPath ? [{ path: model.sampleStartPath, pinned: false }] : [])]);
  let focusedPane = $state(0);
  let savedWorkspaces = $state.raw(loadSavedWorkspaces());
  let activeWorkspace: Pick<SavedWorkspace, 'name' | 'vault'> | undefined;
  let workspaceName = $state('');
  let workspaceToDelete = $state.raw<SavedWorkspace>();
  let workspaceDeleteDialog = $state<HTMLDialogElement>();
  let cancelWorkspaceDelete = $state<HTMLButtonElement>();
  let exportSource = $state.raw<ExportSource>();
  let exportGroup = $state.raw<{ name: string; sources: ExportSource[] }>();
  let exportSeparately = $state(false);
  let printSettings = $state({ ...defaultPrintSettings });
  let presentation = $state.raw<ExportSource>();
  let fullscreenPending = false;
  let exportLayout = $state<ExportLayout>('note');
  let exportBusy = $state(false);
  let exportStatus = $state('');
  let settingsTransferBusy = $state(false);
  let settingsTransferStatus = $state('');
  let printable = $state.raw<{ markup: string; dispose: () => void }>();
  let printSurface = $state<HTMLDivElement>();
  let printStyle = $state('');
  let previousPrintTitle: string | undefined;
  let savingPrintPdf = false;
  let restorePrintDialog: (() => void) | undefined;
  let viewportWidth = $state(window.innerWidth);
  let drawer = $state<Panel>();
  let floatingOutline = $state<HTMLElement>();
  let localGraphOpen = $state(false);
  let closeGraphButton = $state<HTMLButtonElement>();
  let bookmarks = $state.raw(loadBookmarks());
  let bookmarkImportBusy = $state(false);
  let vaultQuery = $state('');
  let vaultSearchMatchCase = $state(false);
  let findReplaceTarget = $state.raw<{ pane: number; note?: NoteDocument; text: string; startAt: number; vault: typeof model.vault }>();
  let vaultSearch = $state.raw<ReturnType<typeof VaultSearch>>();
  let projectPathBar = $state.raw<ReturnType<typeof ProjectPathBar>>();
  let currentModal = $state<Modal | 'plugin-suggestion' | null>(null);
  let settingsReturn = $state.raw<SettingsLocation>();
  let pluginSuggestion = $state.raw<{ options: PluginSuggestionOptions; finish: (id: string | null) => void }>();
  let pluginModal = $state.raw<{ title: string; wide?: boolean; active: () => boolean; mount: PluginMount; finish: (result?: PluginJson) => void }>();
  let pluginDialog = $state<HTMLDialogElement>();
  let palettePluginSelection = '';
  let wordLookup = $state.raw(loadWordLookupSettings());
  let lookupQuery = $state.raw<LookupQuery>({ word: '', mode: 'dictionary' });
  let lookupAnchor = $state.raw<{
    x: number; y: number; restoreFocus: () => void;
    wikipedia?: { term: string; pane: number; path: string; project: string | null };
  }>();
  let builtInSettingsRevision = $state(0);
  const appPlugins = [
    { id: 'journal', name: 'Daily Notes', icon: CalendarDays, requiresProject: true,
      description: 'Create journal notes from templates, browse them in the calendar, or read daily notes as a feed.' },
    { id: 'relationships', name: 'Note Relationships', icon: Link2,
      description: 'Navigate and edit parent, child, previous, next, and peer links in a note relationship graph.' },
  ] as const;
  const bundledPluginList = [
    { id: 'dictionary', name: 'Dictionary & Thesaurus', icon: BookOpen,
      description: 'Look up definitions and synonyms offline. Preview Wikipedia articles in Reading view.' },
    ...appPlugins,
  ];
  const builtInSettings = $derived.by(() => {
    void builtInSettingsRevision;
    return {
      journal: loadBuiltInSettings(vaultKey, 'journal'),
      relationships: loadBuiltInSettings(vaultKey, 'relationships'),
    };
  });
  const dictionaryLibrary = new DictionaryLibrary();
  const relationshipIndex = new RelationshipIndex();
  let showRelationshipGraph = $state(false);
  let terminalTarget = $state.raw<{
    root: string; folder?: string; sha256: string; active: () => boolean; settings: InstalledPlugin['settings'];
  }>();
  type CommunityPanelSession = {
    title: string;
    active: () => boolean;
    run: import('svelte').ComponentProps<typeof CommunityPanel>['run'];
    onrender: (started: number) => void;
    persistent: boolean;
  };
  type PluginPanelContribution = NonNullable<CommunityPluginManifestV15['panels']>[number];
  type CommunityDockSide = 'left' | 'right';
  type CommunityDock = { plugin: string; panel: string; project: string };
  let communityPanel = $state.raw<CommunityPanelSession>();
  let communityDocks = $state.raw<Partial<Record<CommunityDockSide, CommunityDock>>>({});
  $effect(() => {
    if (pluginModal && !pluginModal.active()) pluginModal.finish();
    if (currentModal === 'community-panel' && communityPanel && !communityPanel.active()) closeModal();
    if (currentModal === 'terminal' && terminalTarget && !terminalTarget.active()) closeModal();
  });
  let guidedTourOpen = $state(false);
  let guidedTourReturn = $state.raw<SettingsLocation>();
  let paletteButton: HTMLButtonElement;
  let projectPicker = $state<ProjectPicker>();
  let looseFileViewer = $state<LooseFileViewer>();
  let filePickerState = $state.raw<FilePickerState>({ recent: [], projects: [] });
  let projectRegistration: Promise<unknown> = Promise.resolve();
  type MenuSurface = Panel | 'status' | 'rail' | 'formatting';
  let menuRequest = $state.raw<ContextMenuRequest & { surface?: MenuSurface; row?: string }>();
  let contextMenuMode = $state(loadContextMenuMode());
  let performanceSettings = $state.raw(loadPerformanceSettings());
  let graphics = $state.raw<{ enabled: boolean; enabledAtLaunch: boolean }>();
  let graphicsPending = $state(false);
  let graphicsError = $state('');
  const graphicsAcceleration = $derived(graphics?.enabledAtLaunch !== false);
  $effect(() => {
    const root = document.documentElement;
    const { animations } = performanceSettings;
    root.toggleAttribute('data-no-animations', animations === false || (animations === 'system' && prefersReducedMotion.current));
    root.toggleAttribute('data-no-popup-blur', !performanceSettings.popupBlur);
    root.toggleAttribute('data-smooth-scrolling', performanceSettings.smoothScrolling);
    root.toggleAttribute('data-canvas-acceleration', graphicsAcceleration && performanceSettings.canvasAcceleration);
  });
  let notePanes = $state<HTMLDivElement>();
  let caretPreferences = $state.raw(loadCaretPreferences());
  let keyboard = $state.raw(loadKeyboard());
  let paletteScope = $state<PaletteScope>('all');
  let paletteQuery = $state('');
  let paletteSelectionQuery = $state<string>();
  let paletteNoteResults = $state.raw<PaletteNoteResults>();
  let resumePalette = $state.raw<PaletteSearch>();
  let commandActivity = $state.raw(loadCommandActivity());
  let namedCommands = $state.raw(loadNamedCommands());
  let commandNameDraft = $state.raw<NamedCommand>();
  let pinNamedCommand = $state(false);
  let noteRuleDraft = $state<NoteCreationRule>({ pattern: '', folder: '', reopen: true });
  const dateInsertions = ['date', 'time', 'timestamp'] as const;
  let dateFormats = loadDateFormats();
  let dateFormatDraft = $state({ ...dateFormats });
  let insertionTarget: NoteInsertionTarget | undefined;
  let blockQueryDraft = $state({ tag: '', text: '', folder: '' });
  let attachmentPicker: HTMLInputElement;
  let attachmentPickerTarget: NoteInsertionTarget | undefined;
  let initialLinkLabel = $state('');
  let footnoteName = $state('');
  let footnoteBody = $state('');
  let appearanceSection = $state<AppearanceSection>('colors');
  let newTitle = $state('');
  let projectIconTarget = $state.raw<{ root: string | null; path: string; folder: boolean }>();
  let linkedNotePath = $state('');
  let extraction = $state.raw<{ path: string; text: string; range: NoteRange }>();
  let extractionFolder = $state('');
  let selectionTransfer = $state.raw<{ target: NoteInsertionTarget; destination: string; mode: 'copy' | 'move'; placement?: MergePlacement }>();
  let selectionPlacement = $state<MergePlacement>('append');
  let selectionLeaveLink = $state(true);
  let mergeSource = $state('');
  let mergeDestination = $state('');
  let mergePlacement = $state<MergePlacement>('append');
  let mergePreview = $state.raw<MergePreview>();
  let mergeLoading = $state(false);
  let mergeRequest = 0;
  let templateTarget: (NoteInsertionTarget & { slash?: SlashQuery }) | undefined;
  let namedTemplate = $state.raw<{ target: NoteInsertionTarget; path: string; markdown: string }>();
  let ruleTemplate = $state.raw<{ path: string; markdown: string; apply: (answers: TemplateAnswers) => Promise<void> }>();
  let selectionTemplate: NoteInsertionTarget | undefined;
  let templateNoteFolder = $state('');
  let templateNoteName = $state('');
  let templateFolderNotePath = $state<string>();
  let templateNoteSource = $state<string>();
  let initialTemplatePath = $state<string>();
  let templateDraft = $state('');
  let creatingTemplateFromPicker = $state(false);
  let defaultTemplateRequest = $state.raw<object>();
  let yamlTarget = $state.raw<{ document: NoteDocument; path: string; source: string }>();
  let coverTarget = $state.raw<{ document: NoteDocument; path: string; vault: DesktopVault }>();
  type TemplateAnswers = ReadonlyMap<string, string>;
  let journalTemplate = $state.raw<{ kind: JournalKind; markdown: string; resolve: (answers?: TemplateAnswers) => void }>();
  const currentModalTitle = $derived(!currentModal || currentModal === 'palette' || isSettingsPage(currentModal) ? ''
    : currentModal === 'add-yaml' ? t('Add YAML')
    : currentModal === 'insertion-date-formats' ? t('Configure date and time formats')
    : currentModal === 'insert-footnote' ? t('Insert named footnote')
    : currentModal === 'insert-project-link' ? t('Insert link from project')
    : currentModal === 'insert-attachment' ? t('Insert existing attachment')
    : currentModal === 'set-note-cover' ? t('Choose note cover')
    : currentModal === 'insert-emoji' ? t('Insert emoji')
    : currentModal === 'new-base' ? t('Create base')
    : currentModal === 'command-buttons' ? t('Custom buttons')
    : currentModal === 'terminal' ? t('Project Terminal')
    : currentModal === 'local-mcp' ? t('Local MCP')
    : currentModal === 'vault-properties' ? t('Project properties')
    : currentModal === 'transfer-note-selection' ? selectionTransfer?.mode === 'move' ? t('Move selection to another note') : t('Copy selection to another note')
    : currentModal === 'project-icon' ? t('Customize file icon')
    : currentModal === 'community-panel' ? communityPanel?.title ?? t('Plugin panel')
    : currentModal === 'plugin-suggestion' ? pluginSuggestion?.options.title ?? t('Choose an item')
    : currentModal === 'attachment-inspector' ? t('Attachment inspector')
    : currentModal === 'repair-vault-links' ? t('Repair broken links')
    : currentModal === 'consolidate-attachments' ? t('Consolidate duplicate attachments')
    : currentModal === 'capture' ? t('Quick capture')
    : currentModal === 'journal-calendar' ? t('Journal calendar')
    : currentModal === 'note-feed' ? t('Note feed')
    : currentModal === 'daily-template' && journalTemplate && journalTemplate.kind !== 'daily' ? ({
      weekly: t('Create weekly note'), monthly: t('Create monthly note'), yearly: t('Create yearly note'),
    })[journalTemplate.kind]
    : currentModal === 'named-template' && namedTemplate ? t('Insert template · {name}', { name: noteTitle(namedTemplate.path) })
    : currentModal === 'recent-vaults' && mobileApp ? t('Projects on this device')
    : currentModal === 'export' && mobileApp ? t('Export note')
    : { ...modalTitles, ...projectModalTitles }[currentModal]);
  let journalRunning = $state(false);
  let journalMonth = $state.raw(new Date());
  let dockJournalMonth = $state.raw<{ project: string | null; date: Date }>();
  let journalDateKind = $state<JournalKind>('daily');
  const journalDateLabels = $derived({ daily: t('Daily note'), weekly: t('Weekly note'), monthly: t('Monthly note'), yearly: t('Yearly note') });
  const journalDateExamples: Record<JournalKind, string> = {
    daily: '2026-01-31', weekly: '2026-01-31', monthly: '2026-01', yearly: '2026',
  };
  const currentJournalLabels = $derived({
    daily: t('today’s note'), weekly: t('this week’s note'), monthly: t('this month’s note'), yearly: t('this year’s note'),
  } satisfies Record<JournalKind, string>);
  const journalKindLabels = $derived({ daily: t('daily'), weekly: t('weekly'), monthly: t('monthly'), yearly: t('yearly') });
  type AppendDestination = JournalKind | { path: string };
  type AppendOrigin = { vault: NonNullable<typeof model.vault>; pane: number; path: string };
  let appendTarget = $state.raw<{ origin: AppendOrigin; destination: AppendDestination }>();
  let appendText = $state('');
  let appendField = $state<HTMLTextAreaElement>();
  let appendSource = $state<string>();
  let appendHeading = $state(-1);
  let appendHeadingsLoading = $state(false);
  const appendHeadings = $derived(appendSource === undefined ? [] : noteOutline(appendSource.replace(/^\uFEFF/, '')));
  let managedPath = $state('');
  let newNoteFolder = $state('');
  let moveFolder = $state('');
  let renamePattern = $state('');
  let maintenanceSelection = $state<string>();
  let movePaths = $state.raw<string[]>([]);
  let moveAttachments = $state(false);
  let exclusiveFiles = $state.raw<Set<string>>();
  const moveOwner = $derived(currentModal === 'move' && movePaths.length === 1 && model.notes.some(note => note.path === movePaths[0])
    && model.vault && !model.vault.synced ? movePaths[0] : undefined);
  $effect(() => {
    const owner = moveOwner, vault = model.vault;
    exclusiveFiles = undefined;
    if (!owner || !vault || !moveAttachments) return;
    const controller = new AbortController();
    void model.exclusiveAttachments(owner, vault, undefined, controller.signal).then(files => {
      if (!controller.signal.aborted) exclusiveFiles = files;
    }).catch(error => {
      if (!controller.signal.aborted) modalError = message(error);
    });
    return () => controller.abort();
  });
  let movingTreeEntry = $state(false);
  // Keep controls visually steady while the workspace is inert.
  const quietWorkspaceChange = $derived(movingTreeEntry || model.navigatingNotes);
  const workspaceBusy = $derived(model.busy && !quietWorkspaceChange);
  let pendingTitle = $state<{ path: string; title: string }>();
  const canPickProjectFile = $derived(!desktop || Boolean(model.vault));
  let selectedFiles = $state.raw<ReadonlySet<string>>();
  let selectionCheckboxes = $state(false);
  let formatTarget = $state.raw<{ vault: NonNullable<typeof model.vault>; paths: string[] }>();
  let recentVaults = $state.raw(loadRecentVaults());
  let favoriteVaults = $state.raw(loadFavoriteVaults());
  let mobileProjects = $state.raw<string[]>([]);
  let mobileProjectName = $state('');
  let mobileZipPreview = $state.raw<string[]>();
  let mobileZipName = $state('');
  let mobileZipShown = $state(100);
  let mobileProjectBusy = $state(false);
  let mobileProjectStatus = $state('');
  let mobileDeviceExport = $state.raw<MobileDeviceExport>();
  let treePreferences = $state.raw(loadTreePreferences(null));
  const attachmentCheckMinutes = $derived(treePreferences.attachmentCheckMinutes);
  let attachmentJob = $state.raw<AbortController>();
  let attachmentReport = $state.raw<AttachmentReport>();
  let attachmentScanError = $state('');
  let fileInfoTarget = $state.raw<{ vault: DesktopVault; path: string; folder: boolean; gallery: boolean }>();
  $effect(() => {
    const vault = model.vault;
    const minutes = attachmentCheckMinutes;
    if (!vault || !minutes) return;
    const timer = setInterval(() => { if (model.vault === vault) void checkAttachments(); }, minutes * 60_000);
    return () => clearInterval(timer);
  });
  let selectedTag = $state('');
  let tagScope = $state<TagScope>('project');
  let renameTagFrom = $state('');
  let moveTagNames = $state.raw<readonly string[]>([]);
  let tagMerge = $state<string[]>([]);
  const plannedTagMoves = $derived(currentModal === 'move-tags' ? planTagMoves(moveTagNames, newTitle) : undefined);
  let showHiddenFolders = $state(false);
  let revealFolder = $state<{ path: string; target?: string }>({ path: '' });
  let folderPreview = $state.raw<{ vault: typeof model.vault; path: string }>();
  let mentionSearch = $state.raw<{ project: string | null; path: string }>();
  let pasteResult = $state('');
  let pasteRequest = 0;
  let pdfPicker = $state<HTMLInputElement>();
  let pdfJob: AbortController | undefined;
  let pdfProgress = $state.raw<PdfProgress>();
  let pdfStatus = $state('');
  type CaptureLaunch = { path: string | null; text: string | null; today?: boolean; direct?: string; draftId?: string };
  const captureDraft = $state({ text: '', path: undefined as string | undefined });
  let captureLaunch = $state<{ text: string; path?: string }>();
  let capture = $derived(captureLaunch ?? captureDraft);
  let captureRequests = $state<CaptureLaunch[]>([]);
  let mobileCaptureDrafts = $state.raw(mobileApp ? loadCaptureDrafts() : []);
  let mobileCapture = $state.raw<MobileCaptureDraft>();
  let mobileCaptureOptions = $state(false);
  let mobileCaptureCustom = $state(false);
  let mobileCaptureSaving = $state(false);
  let mobileCaptureDefault = $state<string>();
  let captureShortcut = $state(mobileApp ? loadDirectCaptureShortcut() : undefined);
  let captureSavedNote = $state.raw<{ vault: NonNullable<typeof model.vault>; path: string }>();
  let captureWindowOpened = $state(false);
  let openingCaptureWindow = $state(false);
  let captureWindowListener: Promise<() => void> | undefined;
  let mobileStartupPending = $state(mobileApp);
  let desktopStartupPending = $state(desktopWindow && !secondaryWorkspace && !detachedToken && untrack(() => recentVaults.length > 0));
  let shortcutProject = $state<'capture' | 'today'>();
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
    const viewers = trustedPlugins.fileViewers;
    const providers = viewers.flatMap((viewer, index) => {
      const regular = viewers.findIndex(({ extension, searchOnly }) => !searchOnly && extension === viewer.extension);
      return viewer.search && (viewer.searchOnly || regular === index) ? [viewer.search] : [];
    }).filter((provider, index, all) => all.findIndex(({ extension }) => extension === provider.extension) === index);
    const controller = new AbortController();
    attachmentIndexing = untrack(() => model.indexSearchAttachments(vault, entries, ocr, controller.signal, providers));
    return () => controller.abort();
  });
  let ocrLanguage = $state<OcrLanguage>(rememberedOcr?.language ?? 'eng');
  const ocrSize = $derived(Math.round((ocrCore.bytes + ocrModel(ocrLanguage).bytes) / 1024 ** 2));
  let nativeOcrLanguage = $state('eng');
  let ocrSetupBusy = $state(false);
  let ocrSetupStatus = $state('');
  let cleanPasteEnabled = $state(loadEnabledPreference(cleanPasteKey, true));
  let showPasteOptions = $state(loadEnabledPreference(pasteOptionsStorageKey, true));
  let namePastedImages = $state(loadEnabledPreference(namePastedImagesKey));
  let previewTablePastes = $state(loadEnabledPreference(previewTablePastesKey));
  let autoCloseMarkdown = $state(loadEnabledPreference(autoCloseMarkdownKey, true));
  let newFootnotePlacement = $state(loadNewFootnotePlacement());
  let showFootnotePrompt = $state(loadEnabledPreference(footnotePromptKey, true));
  let modalError = $state('');
  let uiError = $state('');
  let importingAttachments = $state(false);
  let attachmentWrite: ReturnType<typeof model.importAttachments> | undefined;
  const attachmentLinkEdits = new Map<NoteDocument, { path: string; source: Text; revision: number }>();
  const draftsWithoutLinkMarkers = new WeakSet<Text>();
  let attachmentLinkTimer: ReturnType<typeof setTimeout>;
  let attachmentLinkCheck: AbortController | undefined;
  $effect(() => {
    if (!model.vault) return;
    return () => {
      clearTimeout(attachmentLinkTimer);
      attachmentLinkCheck?.abort();
      attachmentLinkEdits.clear();
    };
  });
  let recordingPhase = $state<'permission' | 'recording' | 'saving'>();
  let recordingNote = $state('');
  let recording: AudioRecording | undefined;
  let feedback = $state('');
  let feedbackTimer: ReturnType<typeof setTimeout>;
  let lastGrant: typeof model.vault;
  let colorHeading = $state.raw<Section>();
  let theme = $state.raw(loadTheme());
  let projectSettings = $state.raw<ProjectSettings>();
  let useProfileSettings = $state(false);
  type Library = Parameters<NonNullable<NonNullable<TrustedPluginContextV15['notes']>['registerLibrary']>>[0];
  let library = $state.raw<{ owner: string; data: Library; defaults?: ProjectSettings }>();
  const activeProjectSettings = $derived(useProfileSettings ? undefined : projectSettings ?? library?.defaults);
  let projectSettingsReady = $state(false);
  let projectSettingsWriting = $state(false);
  let projectSettingsReadError = $state('');
  let projectSettingsSaveError = $state('');
  const projectSettingsError = $derived(projectSettingsReadError || projectSettingsSaveError);
  let projectSettingsSession: {
    vault: DesktopVault;
    text?: string;
    read: number;
    pending?: Promise<void>;
    failed: boolean;
  } | undefined;
  const styleManager = new StyleManager();
  const activeStyle = $derived(styleManager.active(theme));
  const themeSheet = $derived(activeStyle && styleSettingsSource('theme', activeStyle));
  const snippetSheets = $derived(styleManager.snippets().map((snippet) => styleSettingsSource('snippet', snippet)));
  const configurableStyles = $derived((themeSheet ? [themeSheet, ...snippetSheets] : snippetSheets).filter(({ groups, invalid }) => groups.length || invalid));
  let themeDefaults = $state.raw<ThemeDefaults>();
  let interfaceScale = $state(1);
  $effect(() => {
    if (!styleManager.ready || activeProjectSettings) return;
    const next = migrateBundledThemes(theme, (id, mode) => Boolean(styleManager.selectedTheme(id, mode)));
    if (next !== theme) updateTheme(next);
  });
  $effect(() => {
    const applied = applyTheme(theme, themeSheet, snippetSheets, themeSheet || snippetSheets.length ? viewportWidth : undefined);
    themeDefaults = applied.defaults;
    interfaceScale = applied.interfaceScale;
    untrack(() => { for (const ui of paneUI) ui.editor?.remeasure(); });
  });
  let recoveryItems = $state.raw<RecoveryItem[]>([]);
  let recoveryPath = $state<string>();
  let recoveryRequest = 0;
  let selectedRecovery = $state.raw<RecoveryItem>();
  let loadingRecovery = $state(false);
  const recoveryLabels = $derived({ previous: t('Previous version'), outside: t('Other version'), edits: t('Your edits'), draft: t('Unsaved draft'), backup: t('Automatic backup') });

  let dialog: HTMLDialogElement;
  let field = $state<HTMLInputElement | HTMLTextAreaElement>();
  const compact = $derived(viewportWidth <= 900);
  const singlePane = $derived(Boolean(focusMode || distractionFree));
  const autoExplorer = $derived(!singlePane && layout.panels.explorer.visible && layout.panels.explorer.autoHide);
  const autoDetails = $derived(!singlePane && layout.panels.details.visible && layout.panels.details.autoHide);
  const sharedAutoEdge = $derived(autoExplorer && autoDetails && layout.panels.explorer.side === layout.panels.details.side);
  const explorer = $derived(!singlePane && (compact || autoExplorer ? drawer === 'explorer' : layout.panels.explorer.visible));
  const docks = $derived(localGraphOpen && !layout.panels.details.visible
    ? { ...layout.panels, details: { ...layout.panels.details, visible: true } } : layout.panels);
  const linksPanel = $derived(!singlePane && (compact || autoDetails ? drawer === 'details' : docks.details.visible));
  $effect(() => { if (!singlePane && (compact || autoDetails) && drawer !== 'details') localGraphOpen = false; });
  const pane = $derived(panes[focusedPane]);
  const currentUI = $derived(paneUI[focusedPane]);
  const activeEditor = $derived(currentUI.blockFocus ? undefined : currentUI.editor);
  const view = $derived(pane.view ?? layout.view);
  const showLookupTab = $derived(wordLookup.installed && wordLookup.panel);
  $effect(() => {
    if ((!singlePane && !linksPanel) || (temporaryDetailsTab === 'lookup' && !showLookupTab)) temporaryDetailsTab = undefined;
  });
  const availableDetailsTabs = $derived(detailsTabs.filter((tab) =>
    (tab !== 'lookup' || showLookupTab) && ((tab !== 'attachments' && tab !== 'calendar') || model.vault)));
  const sidebarTabs = $derived(availableDetailsTabs.filter((tab) => tab === temporaryDetailsTab || !layout.hiddenDetailsTabs.includes(tab)));
  const sidebarTab = $derived(temporaryDetailsTab && sidebarTabs.includes(temporaryDetailsTab) ? temporaryDetailsTab
    : sidebarTabs.includes(layout.detailsTab) ? layout.detailsTab : sidebarTabs.at(0));
  const relationshipGraph = $derived(!model.indexing
    ? relationshipIndex.update(model.notes, (path) => model.noteSourceSnapshot(path), model.resolver, builtInSettings.relationships) : undefined);
  const stacked = $derived(layout.splitDirection === 'rows' || viewportWidth < 620);
  const notePanesStacked = $derived(layout.noteSplitDirection === 'rows' || layout.noteSplitDirection === 'auto' && viewportWidth < 750);
  const paneLayout = $derived.by((): PaneLayout | undefined => {
    if (panes.length === 1) return 'single';
    if (panes.length === 2) {
      const stacked = trustedGrid ? trustedGrid.bounds[0][0] === trustedGrid.bounds[1][0] : notePanesStacked;
      return stacked ? 'rows' : 'columns';
    }
    if (panes.length === 4 && trustedGrid?.columns === fourPaneGrid.columns && trustedGrid.rows === fourPaneGrid.rows
      && trustedGrid.areas.every((area, index) => area === fourPaneGrid.areas[index])) return 'grid';
  });
  const PaneLayoutIcon = $derived(paneLayouts.find(({ id }) => id === paneLayout)?.icon ?? PanelsTopLeft);
  const showPaneTabBars = $derived(panes.length > 1 && !singlePane);
  const order = $derived(compact || singlePane ? ['document'] as const : dockOrder(docks));
  const documentDockIndex = $derived(order.indexOf('document'));
  const editorEdgeDocks = $derived([order[documentDockIndex - 1], order[documentDockIndex + 1]]);
  const railWidth = $derived(Math.round((compact ? 46 : 48) * interfaceScale));
  const railSpace = $derived(!singlePane && layout.toolRail === 'shown' && !mobileApp ? railWidth : 0);
  const statusBar = $derived(singlePane ? 'off' : layout.statusBar);
  const widths = $derived(dockWidths(docks, viewportWidth, railSpace));
  const previewOpen = $derived(layout.explorerTab === 'files' && folderPreview !== undefined && folderPreview.vault === model.vault);
  const previewColumn = 220;
  const previewWidth = $derived(previewOpen && !compact && (autoExplorer
    || viewportWidth - railSpace - widths.explorer - (order.some((id) => id === 'details') ? widths.details : 0) >= 364 + previewColumn)
    ? previewColumn : 0);
  const explorerWidth = $derived(widths.explorer + previewWidth);
  const columns = $derived(`${railSpace}px ${order.map((id) => id === 'document' ? 'minmax(0, 1fr)' : `${id === 'explorer' ? explorerWidth : widths[id]}px`).join(' ')}`);
  const documentStart = $derived(railSpace + order.slice(0, documentDockIndex)
    .reduce((offset, id) => offset + (id === 'document' ? 0 : id === 'explorer' ? explorerWidth : widths[id]), 0));
  const activeItem = $derived(pane.active);
  const windowTitle = $derived.by(() => {
    const name = activeItem.startsWith(pluginTabPrefix) ? pluginViewTitle(activeItem) ?? t('Plugin view')
      : isMarkdown(activeItem) ? displayedNoteTitle(activeItem) : fileName(activeItem);
    const label = name || (panes.length > 1 ? t('Note pane {number}', { number: focusedPane + 1 }) : model.vault?.name);
    return label ? `${label} — Lode` : 'Lode';
  });
  $effect(() => {
    if (!desktopWindow) return;
    void getCurrentWindow().setTitle(windowTitle).catch(() => undefined);
  });
  const note = $derived(model.documents.get(activeItem));
  $effect(() => {
    if (distractionFree && (!note || view === 'read' || currentUI.blockFocus)) untrack(() => { void leaveDistractionFree(); });
  });
  const activePath = $derived(note?.active ?? '');
  const defaultSharedFolder = $derived(model.entries.find(({ path, kind }) => kind === 'folder' && path.toLowerCase() === 'attachments')?.path ?? 'Attachments');
  const attachmentFolders = $derived([...new Set([defaultSharedFolder, ...model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path),
    ...(treePreferences.attachments.mode === 'shared' ? [treePreferences.attachments.folder] : [])])].sort((a, b) => a.localeCompare(b)));
  const journalDates = $derived(new Map(journalKinds.map((kind) => [kind, journalNoteDate(kind, activePath, builtInSettings.journal[kind])])));
  const currentJournalKind = $derived(journalKinds.find((kind) => journalDates.get(kind)));
  const activeJournalDate = $derived.by(() => {
    const date = currentJournalKind && journalDates.get(currentJournalKind);
    return date && currentJournalKind === 'weekly' ? shiftDay(date, 3) : date;
  });
  const journalPaths = $derived(new Map(model.notes.map(({ path }) => [path.toLowerCase(), path])));
  const journalSource = (path: string) => model.noteSourceSnapshot(path);
  const activeTitle = $derived(activePath ? noteTitle(activePath) : '');
  const draft = $derived(note?.draft ?? '');
  const draftSnapshot = $derived(note?.draftSnapshot ?? '');
  const attachment = $derived.by(() => activeItem && !activeItem.startsWith(pluginTabPrefix) && !isMarkdown(activeItem) ? activeItem : '');
  const vaultKey = $derived(model.vault?.root ?? null);
  let tagColorOverride = $state.raw<{ project: string | null; colors: ReadonlyMap<string, TagColor> }>();
  const browserTagColors = $derived(tagColorOverride?.project === vaultKey ? tagColorOverride.colors : loadTagColors(vaultKey));
  const sidebarJournalMonth = $derived(dockJournalMonth?.project === vaultKey ? dockJournalMonth.date : activeJournalDate ?? new Date());
  const linkableProjects = $derived([...recentVaults, ...favoriteVaults, ...(vaultKey ? [vaultKey] : [])]);
  $effect(() => {
    const lookup = lookupAnchor?.wikipedia;
    if (lookup && (view !== 'read' || lookup.pane !== focusedPane || lookup.path !== activePath || lookup.project !== vaultKey)) {
      closeLookup(false);
    }
  });
  let iconStorageRevision = $state(0);
  const projectIcons = $derived.by(() => {
    iconStorageRevision;
    return loadProjectIcons(vaultKey);
  });

  const tagIcons = $derived(new Map([...projectIcons].flatMap(([key, icon]) =>
    key.startsWith('tag:') ? [[key.slice(4), icon] as const] : [])));
  const taggedNoteIcons = $derived.by(() => {
    const icons = new Map<string, IconAssignment>();
    // A narrower branch overrides its parent, with stable ordering for unrelated tags.
    const keys = [...tagIcons.keys()].sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b));
    for (const key of keys) {
      for (const path of model.tagBranches.get(key)?.paths ?? []) {
        if (!icons.has(path)) icons.set(path, tagIcons.get(key)!);
      }
    }
    return icons;
  });

  function projectIconFor(path: string, kind?: VaultEntry['kind']) {
    if (path.startsWith(pluginTabPrefix)) return;
    const property = (kind === undefined ? isMarkdown(path) : kind === 'note') && !projectIcons.has(path)
      ? frontmatterIcon(model.noteSourceSnapshot(path)) ?? taggedNoteIcons.get(path) : undefined;
    return resolveProjectIcon(projectIcons, path, property);
  }

  function changeProjectIcons(next: ReadonlyMap<string, IconAssignment>) {
    saveProjectIcons(vaultKey, next);
    iconStorageRevision++;
  }

  function openProjectIcon(path: string, folder = false) {
    projectIconTarget = { root: vaultKey, path, folder };
    return showModal('project-icon');
  }

  function assignProjectIcon(icon: IconAssignment | undefined) {
    const target = projectIconTarget;
    if (!target || target.root !== vaultKey) { closeModal(); return; }
    const next = new Map(projectIcons);
    if (icon) next.set(target.path, icon);
    else next.delete(target.path);
    try { changeProjectIcons(next); closeModal(); }
    catch (error) { modalError = message(error); }
  }
  let pluginsReady = $state(false);
  const activeCommunity = $derived(!pluginsReady || model.vault?.synced ? [] : community.forProject(vaultKey));
  const searchAnswerPlugin = $derived(desktopWindow && vaultKey ? activeCommunity.find((plugin) =>
    hasLodeAiSearchAnswers(plugin) && community.hasPermission(plugin, vaultKey, 'ai:ask')
    && community.hasPermission(plugin, vaultKey, 'app:trusted')) : undefined);
  const searchResultAddon = $derived.by(() => {
    const plugin = searchAnswerPlugin;
    const vault = model.vault;
    if (!plugin || !vault) return;
    return lodeAiSearchAddon(plugin, () => searchAnswerPlugin === plugin && model.vault === vault,
      { performance: community.performance, project: vault.root });
  });
  const paletteMeaningUnavailable = $derived.by(() => {
    if (!desktopWindow) return t('Search by meaning requires Lode AI. Download it from Official plugins in Lode Desktop.');
    if (!community.plugins.some(hasLodeAiUi)) return t('Search by meaning requires Lode AI. Download or update it from Official plugins.');
    if (!vaultKey || model.vault?.synced) return t('Open a local project.');
    if (!activeCommunity.some((plugin) => hasLodeAiUi(plugin) && community.hasPermission(plugin, vaultKey, 'ai:ask'))) {
      return t('Enable Lode AI and allow AI access for this project in Official plugins.');
    }
    return '';
  });
  const projectGitPlugin = $derived(community.plugins.find((plugin) => plugin.official && plugin.manifest.id === projectGitId));
  function projectGitBadgesAllowed(root: string) {
    const plugin = projectGitPlugin;
    if (!desktopWindow || !plugin || !community.active(plugin, root)) return false;
    const grants = community.permissions(plugin, root);
    return grants.includes('app:trusted') && grants.includes('vault:read') && grants.includes('attachments:read');
  }
  const gitBadgeVault = $derived(model.vault && !model.vault.synced && projectGitBadgesAllowed(model.vault.root) ? model.vault : null);
  const gitSyncStatusKey = 'lode.show-git-sync-status.v1';
  let showGitSyncStatus = $state(loadEnabledPreference(gitSyncStatusKey));
  let gitChanges = $state.raw<{ vault: DesktopVault; changes: ReadonlyMap<string, GitFileChange> }>();
  let gitSync = $state.raw<{ vault: DesktopVault; state: GitSyncState }>();
  let refreshGitChanges: (() => void) | undefined;
  $effect(() => {
    const vault = gitBadgeVault;
    if (!vault) return;
    const watch = watchGitChanges(vault.root, showGitSyncStatus, (changes, sync) => {
      if (gitBadgeVault !== vault) return;
      if (changes) gitChanges = { vault, changes: new Map(changes.map((change) => [change.path, change])) };
      gitSync = sync ? { vault, state: sync } : undefined;
    });
    refreshGitChanges = watch.refresh;
    return () => {
      watch.dispose();
      refreshGitChanges = undefined;
      gitChanges = undefined;
      gitSync = undefined;
    };
  });
  $effect(() => {
    if (gitBadgeVault && !model.busy) refreshGitChanges?.();
  });
  const gitFileChanges = $derived(gitBadgeVault === gitChanges?.vault ? gitChanges?.changes : undefined);
  const gitSyncState = $derived(showGitSyncStatus && gitBadgeVault === gitSync?.vault ? gitSync?.state : undefined);
  const gitSyncLabels = $derived({
    synced: t('Git: Synced with last known upstream'),
    unsynced: t('Git: Unsynced changes'),
    noUpstream: t('Git: No remote upstream'),
    error: t('Git: Last sync failed'),
    paused: t('Git: Last sync paused'),
    unavailable: t('Git: Status unavailable'),
  });
  function pickerGitBranches(roots: string[]) {
    return readGitBranches(roots.filter(projectGitBadgesAllowed));
  }
  const mcpPlugin = $derived(desktopWindow && vaultKey ? activeCommunity.find((plugin) =>
    hasLodeAiUi(plugin) && community.hasPermission(plugin, vaultKey, 'app:trusted')) : undefined);
  const mcpProject = $derived(mcpPlugin ? model.vault : undefined);
  let mcpWorkspaceReady = Promise.resolve();
  let mcpSharingProject = $state<DesktopVault>();
  $effect.pre(() => {
    if (desktopWindow) {
      mcpSharingProject = undefined;
      mcpWorkspaceReady = invoke<void>('mcp_workspace', { project: mcpProject?.root ?? null, owner: mcpPlugin?.sha256 ?? null });
      void mcpWorkspaceReady.catch(() => undefined);
    }
  });

  function mcpView(vault: DesktopVault, plugin: InstalledPlugin) {
    const active = () => mcpProject === vault && mcpPlugin?.sha256 === plugin.sha256;
    async function send(request: McpRequest | { action: 'prepareEdit'; id: string }
      | { action: 'prepareBatch'; id: string; selected: number[] } | { action: 'checkDaily'; id: string; path: string }) {
      await mcpWorkspaceReady;
      if (!active()) throw new Error(t('MCP project access ended.'));
      const status = await invoke<McpStatus>('mcp_settings', { project: vault.root, request });
      if (!active()) throw new Error(t('MCP project access ended.'));
      mcpSharingProject = status.sharing ? vault : undefined;
      if (request.action === 'status' || request.action === 'finishDraft') status.undoBatchId = await model.latestMcpBatch(vault);
      return status;
    }
    return { plugin, active, timing: { performance: community.performance, project: vault.root }, view: {
      name: vault.name,
      folders: () => model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path),
      send: (request: McpRequest) => send(request),
      copy: (text: string) => copy(text, false),
      async saveDraft(id: string) {
        const note = await model.createMcpDraft(vault, async () => {
          const status = await send({ action: 'status' });
          const draft = status.sharing?.drafts.find((candidate) => candidate.id === id);
          if (!draft || (draft.kind !== undefined && draft.kind !== 'new')) throw new Error(t('This new note proposal is no longer available.'));
          return draft;
        }, active);
        notify(t("Saved {path}", { path: note.path }));
        return active() ? send({ action: 'finishDraft', id, saved: true }) : { sharing: null, activity: [] };
      },
      async applyEdit(id: string) {
        const path = await model.applyMcpEdit(vault, async () => {
          const { preparedEdit } = await send({ action: 'prepareEdit', id });
          if (!preparedEdit) throw new Error(t('This edit is no longer available.'));
          return preparedEdit;
        }, active);
        notify(t("Saved {path}", { path }));
        return active() ? send({ action: 'finishDraft', id, saved: true }) : { sharing: null, activity: [] };
      },
      async applyBatch(id: string, selected: number[]) {
        await model.applyMcpBatch(vault, id, async () => {
          const { preparedBatch } = await send({ action: 'prepareBatch', id, selected });
          if (!preparedBatch) throw new Error(t('This batch is no longer available.'));
          return preparedBatch;
        }, () => active() && mcpSharingProject === vault);
        notify(t("Applied {count} MCP edits", { count: selected.length }));
        return active() ? send({ action: 'finishDraft', id, saved: true }) : { sharing: null, activity: [] };
      },
      async undoBatch(id: string) {
        await model.undoMcpBatch(vault, id, active);
        notify(t('Undid MCP batch'));
        return send({ action: 'status' });
      },
      async saveDaily(id: string) {
        const status = await send({ action: 'status' });
        const draft = status.sharing?.drafts.find((candidate) => candidate.id === id);
        const day = draft?.kind === 'daily' && parseJournalDate(draft.date, 'daily');
        if (!day) throw new Error(t('This daily note proposal is no longer available.'));
        let choseFields = false;
        try {
          const path = await performJournalAction('daily', day, undefined, {
            active: () => active() && mcpSharingProject === vault,
            check: async (path) => { await send({ action: 'checkDaily', id, path }); },
            onFields: () => { choseFields = true; },
          });
          return path && active() ? await send({ action: 'finishDraft', id, saved: true }) : await send({ action: 'status' });
        } catch (error) {
          if (choseFields) uiError = message(error);
          throw error;
        } finally {
          if (choseFields && active() && !currentModal) void showModal('local-mcp');
        }
      },
    } };
  }
  const pluginBaseViews = $derived.by(() => {
    const views = trustedPlugins.baseViews.map(({ type, title, options }) => ({ type, title, options }));
    const types = new Set(views.map(({ type }) => type));
    for (const plugin of activeCommunity) {
      if (!vaultKey || !community.hasPermission(plugin, vaultKey, 'vault:read')) continue;
      for (const { id, title } of plugin.manifest.panels ?? []) {
        const type = `${plugin.manifest.id}:${id}`;
        if (plugin.manifest.baseViews?.includes(id) && !types.has(type)) views.push({ type, title, options: undefined });
      }
    }
    return views;
  });
  const pluginSyntax = $derived.by(() => {
    const rules = vaultKey ? activeCommunity.flatMap((plugin): MarkdownSyntaxRule[] => community.hasPermission(plugin, vaultKey!, 'editor:extensions')
      ? [...(plugin.manifest.markdownSyntax ?? []).map(({ id, style, body }) => ({ name: `${plugin.manifest.id}/${id}`, style, body })),
        ...(plugin.manifest.markdownBlocks ?? []).map(({ id, body }) => ({ name: `${plugin.manifest.id}/${id}`, body }))] : []) : [];
    // Notes from Kanban Boards keep their original fence when Tasks and Planning takes over.
    const planningBoard = rules.find((rule) => rule.name === planningBoardName && isPluginBlockRule(rule));
    if (planningBoard && !rules.some(({ name }) => name === legacyKanbanBoardName)) {
      rules.push({ ...planningBoard, name: legacyKanbanBoardName });
    }
    rules.unshift(...inlinePropertySyntax);
    return rules.length ? rules : emptyMarkdownSyntax;
  });
  $effect(() => {
    setMarkdownSyntax(pluginSyntax);
    untrack(() => model.setPluginMarkdownSyntax(pluginSyntax));
    return () => setMarkdownSyntax(emptyMarkdownSyntax);
  });
  const pluginSerializers = $derived.by(() => {
    const rules = new Set(pluginSyntax.map((rule) => `${isPluginBlockRule(rule) ? 'block' : 'inline'}:${rule.name}`));
    const serializers = trustedPlugins.serializers.filter(({ kind, name }) => rules.has(`${kind}:${name}`));
    const planningBoard = serializers.find(({ kind, name }) => kind === 'block' && name === planningBoardName);
    if (planningBoard && rules.has(`block:${legacyKanbanBoardName}`)
      && !serializers.some(({ kind, name }) => kind === 'block' && name === legacyKanbanBoardName)) {
      serializers.push({ ...planningBoard, name: legacyKanbanBoardName });
    }
    serializers.unshift(...inlinePropertySerializers);
    return serializers.length ? serializers : emptyMarkdownSerializers;
  });
  $effect(() => {
    setMarkdownSerializers(pluginSerializers);
    return () => setMarkdownSerializers(emptyMarkdownSerializers);
  });
  $effect(() => {
    const vault = model.vault;
    const granted = vault && desktop
      ? activeCommunity.filter((plugin) => !hasLodeAiUi(plugin) && community.hasPermission(plugin, vault.root, 'app:trusted')) : [];
    const trustedGrants = new Map(granted.map((plugin) => [plugin.manifest.id, community.permissions(plugin, vault!.root)]));
    untrack(() => trustedPlugins.reconfigure(vault?.root ?? null, vault ?? undefined, granted,
      (plugin) => !!vault && model.vault === vault && community.hasPermission(plugin, vault.root, 'app:trusted') &&
        String(community.permissions(plugin, vault.root)) === String(trustedGrants.get(plugin.manifest.id)),
      trustedGrants,
      (owner, active, dispose, signal, grants, measure) => ({
        ...trustedProjectAccess(vault!, owner, active, dispose, signal, grants, measure),
        exports: () => officialExportAccess(vault!, model, active, grants, notify, (path) => {
          const markdown = model.documents.get(path)?.draft;
          const readNote = readPreviewNote;
          return {
            title: noteTitle(path), path, markdown, vault: vault!, resolver: model.resolver, readNote,
            trustedMarkdown, pluginSyntax, pluginSerializers, listPattern,
          };
        }),
        workspace: {
          getLayout: () => { if (!active()) throw new Error(t('The workspace is unavailable.')); return getTrustedLayout(); },
          setLayout: (tree) => changeTrustedLayout(tree, active),
          openView: (path, index = focusedPane) => active() && panes[index] ? openFileTab(path, index) : Promise.resolve(false),
          openFile: (path, index = focusedPane, { preserveFocus = false } = {}) =>
            active() && panes[index] && model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')
              ? openFileTab(path, index, panes, 'workspace', preserveFocus ? null : index) : Promise.resolve(false),
        },
        panes: {
          getPanes: () => { if (!active()) throw new Error(t('The workspace is unavailable.')); return trustedPaneState(); },
          splitPane: (index, direction, ratio) => splitTrustedPane(index, direction, ratio, active),
          closePane: (index) => active() ? closeTrustedPane(index) : Promise.resolve(false),
          focusPane: (index) => focusTrustedPane(index, active),
          setPaneView: async (index, mode) => active() && setPluginPaneView(index, mode),
          moveTab: (path, from, to) => active() ? movePluginTab(path, from, to) : Promise.resolve(false),
          closeTab: async (path, index = focusedPane) => active() && !!panes[index]?.tabs.some((tab) => tab.path === path)
            && (isManagedPluginTab(path) ? closePluginTab(path, index) : activateTabs(closeTab(panes[index], path), index)),
        },
        windows: {
          current: () => {
            if (!active()) throw new Error(t('The workspace is unavailable.'));
            const id = getCurrentWindow().label;
            return { id, kind: id.startsWith('note-') ? 'file' : id.startsWith('project-') ? 'project' : 'main' };
          },
          openProject: async () => {
            if (!active() || model.busy || recordingPhase) return false;
            model.busy = model.managingFiles = true;
            try {
              if (!await model.flush() || !active()) return false;
              await launchProjectWindow(vault!.root);
              return true;
            } finally { model.busy = model.managingFiles = false; }
          },
          openFile: async (path, options) => {
            if (!active() || !safeRelative(path) || !model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) return false;
            return openFileWindow(path, options, active);
          },
        },
        dialogs: {
          suggest: (options) => suggestForPlugin(options, active, dispose),
          open: (modal) => openTrustedModal(modal, active, dispose),
        },
        viewPosition: (path) => {
          const index = panes.findIndex(({ tabs }) => tabs.some((tab) => tab.path === path));
          if (!active() || index < 0) return;
          const selected = panes[index].active === path;
          const focused = selected && focusedPane === index;
          return { pane: index, selected, focused, visible: selected && (!singlePane || focused),
            pinned: panes[index].tabs.some((tab) => tab.path === path && tab.pinned) };
        },
        saveSettings: async (values) => {
          const plugin = granted.find((item) => item.manifest.id === owner);
          if (!plugin || !active()) throw new Error(t('Plugin settings are unavailable.'));
          await community.savePluginSettings(plugin, values, true);
        },
        files: {
          read: (path) => readPluginFile(vault!, path, active),
          attachmentVersion: (path) => vault!.pluginAttachmentVersion(path, active),
          watch: (fn) => watchPluginFiles(vault!.root, (event) => {
            try { measure('File watch callback', () => fn(event), true); }
            catch (error) { community.record(owner, 'error', message(error)); }
          }, active, dispose),
          mount: () => pickPluginMount(active, dispose),
          deletePermanent: (path, options) => deleteTrustedFile(vault!, owner, path, options?.recursive === true, active),
        },
        transfers: resumablePluginTransfers(vault!, JSON.stringify([owner, granted.find((plugin) => plugin.manifest.id === owner)?.repository]),
          active, (stream) => model.finishPluginAttachment(vault!, stream, active)),
      })));
  });
  $effect(() => {
    community.syncProcesses(vaultKey, activeCommunity, model.vault ?? undefined);
    for (const plugin of activeCommunity) if (vaultKey) community.permissions(plugin, vaultKey);
    untrack(() => { void pluginTransfers.prune().catch(() => {}); });
  });
  community.onTimer = (plugin, id, active) => model.vault
    ? runLifecycle(plugin, model.vault, { type: 'timer', id }, active) : Promise.resolve(false);
  const pluginTabPrefix = 'plugin-view:';
  // The empty plugin ID reserves these workspace-only tabs for Lode.
  const searchTabPrefix = `${pluginTabPrefix}/search-`;
  const searchTabs = $state<Record<string, SearchTab>>({});
  $effect(() => {
    const open = new Set(panes.flatMap(({ tabs }) => tabs.map(({ path }) => path)));
    const closed = new Set(panes.flatMap((pane) => pane.closed.map(({ path }) => path)));
    untrack(() => {
      for (const path of Object.keys(searchTabs)) {
        if (open.has(path)) continue;
        if (closed.has(path)) searchTabs[path].page = undefined;
        else delete searchTabs[path];
      }
    });
  });
  function isManagedPluginTab(path: string) {
    return path.startsWith(pluginTabPrefix) && path.split('/').length === 3;
  }
  const jobPlugins = $derived(activeCommunity.filter((plugin) =>
    !!plugin.manifest.jobs?.length && !!vaultKey && community.hasPermission(plugin, vaultKey, 'process:run')));
  $effect(() => {
    const vault = model.vault;
    const plugins = jobPlugins;
    if (!vault || !plugins.length) return;
    let stopped = false;
    let running = false;
    const deliver = async () => {
      if (stopped || running || model.busy) return;
      running = true;
      try {
        for (const plugin of plugins) {
          const id = plugin.manifest.id;
          const active = () => !stopped && model.vault === vault && community.hasPermission(plugin, vault.root, 'process:run');
          await pluginJobs(vault.root, id, plugin.sha256, plugin.manifest.jobs ?? [], active).deliver(({ key, task, data, attempt }, live) =>
            runLifecycle(plugin, vault, { type: 'job', key, task, data, attempt }, live));
        }
      } catch (error) { if (!stopped) console.warn('Could not dispatch plugin jobs', error); }
      finally { running = false; }
    };
    void deliver();
    const timer = setInterval(deliver, 1500);
    return () => { stopped = true; clearInterval(timer); };
  });

  let lastWorkspaceEvent = '';
  let lastIndexReady: object | undefined;
  $effect(() => {
    const vault = model.vault;
    const watchers = activeCommunity;
    const indexReady = vault && !model.indexing;
    const paths = panes.flatMap((pane) => pane.tabs.map(({ path }) => path)).filter((path) => !path.startsWith(pluginTabPrefix));
    const event: PluginEvent = { type: 'workspace-change', path: activeItem && !activeItem.startsWith(pluginTabPrefix) ? activeItem : null,
      view: activePath ? view : null, pane: focusedPane, paths: [...new Set(paths)].slice(0, 128) };
    const key = JSON.stringify([vault?.root, watchers.map((plugin) => plugin.sha256), event]);
    const changed = key !== lastWorkspaceEvent;
    const ready = indexReady && lastIndexReady !== vault;
    lastWorkspaceEvent = key;
    lastIndexReady = indexReady ? vault : undefined;
    if (!vault) return;
    for (const plugin of watchers) {
      if (changed) void runLifecycle(plugin, vault, event);
      if (ready) void runLifecycle(plugin, vault, { type: 'index-ready' });
    }
  });
  const communityTabs = $derived.by(() => {
    const tabs = new Map<string, CommunityPanelSession>();
    for (const plugin of activeCommunity) for (const panel of plugin.manifest.panels ?? []) {
      if (panel.dock !== 'tab') continue;
      const path = `${pluginTabPrefix}${plugin.manifest.id}/${panel.id}`;
      const session = makeCommunityPanel(plugin, panel, () => panes.some(({ active }) => active === path));
      if (session) tabs.set(path, session);
    }
    return tabs;
  });
  function pluginViewTitle(path: string) {
    if (path.startsWith(searchTabPrefix) && searchTabs[path]) {
      const query = searchTabs[path].query.trim();
      return query ? t('Search: {query}', { query }) : t('Search tab');
    }
    return trustedPlugins.views.find((view) => view.path === path)?.title ?? communityTabs.get(path)?.title;
  }
  $effect(() => {
    trustedPaneState();
    trustedPlugins.views;
    singlePane;
    // Wait for the tab and layout changes from the same navigation to settle together.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) untrack(() => trustedPlugins.syncWorkspace(trustedPaneState()));
    });
    return () => { cancelled = true; };
  });
  $effect(() => {
    if (!model.busy && panes.some(({ tabs: open }) => open.some(({ path }) => path.startsWith(pluginTabPrefix) && !pluginViewTitle(path)))) {
      untrack(() => { void reconcileTabs(); });
    }
  });
  let pluginQueries = $state.raw(new Map<string, {
    vault: NonNullable<typeof model.vault>; plugin: InstalledPlugin; id: string; options: PluginSearchOptions; last?: string;
  }>());
  $effect(() => {
    const vault = model.vault;
    const plugins = activeCommunity;
    const registered = pluginQueries;
    const queries = [...registered].filter(([, entry]) => entry.vault === vault
      && plugins.some((plugin) => plugin.manifest.id === entry.plugin.manifest.id && plugin.sha256 === entry.plugin.sha256));
    if (queries.length !== registered.size) untrack(() => { pluginQueries = new Map(queries); });
    if (!vault || !queries.length || model.busy) return;
    // Depend on the committed index, including extraction results and indexing progress.
    model.searchCorpusSnapshot;
    model.indexing;
    model.indexMisses;
    model.searchAttachmentsPending;
    model.searchIndexMisses;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      for (const [key, query] of queries) {
        const active = () => !controller.signal.aborted && vault === model.vault && pluginQueries.get(key) === query
          && community.hasPermission(query.plugin, vault.root, 'vault:read');
        if (!active()) continue;
        try {
          const page = await model.pluginSearchPage(query.options, controller.signal, community.hasPermission(query.plugin, vault.root, 'attachments:read'));
          if (!active()) continue;
          const value = JSON.stringify(page);
          if (value === query.last) continue;
          const delivered = await runLifecycle(query.plugin, vault, { type: 'query-change', id: query.id, page }, active);
          if (delivered && active()) query.last = value;
        } catch (error) {
          if (active()) community.record(query.plugin.manifest.id, 'warn', t("Query {id}: {reason}", { id: query.id, reason: message(error) }));
        }
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  });
  const communityEditor = $derived.by((): PluginEditorHooks | undefined => {
    const vault = model.vault;
    const analyze = activeCommunity.filter((plugin) => plugin.manifest.editor?.includes('analyze') && vault && community.hasPermission(plugin, vault.root, 'editor:read'));
    const complete = activeCommunity.filter((plugin) => plugin.manifest.editor?.includes('complete') && vault && community.hasPermission(plugin, vault.root, 'editor:read'));
    if (!vault) return;
    const keybindings = activeCommunity.flatMap((plugin) => community.hasPermission(plugin, vault.root, 'editor:extensions')
      ? (plugin.manifest.keybindings ?? []).map(({ key, command }) => ({
        key, run: () => {
          if (model.busy || model.vault !== vault || !community.hasPermission(plugin, vault.root, 'editor:extensions')) return false;
          void runCommunityCommand(plugin, command).catch((error) => { uiError = message(error); });
          return true;
        },
      })) : []);
    const marks = activeCommunity.flatMap((plugin) => community.hasPermission(plugin, vault.root, 'editor:extensions')
      ? plugin.manifest.editorMarks ?? [] : []).slice(0, 64);
    const extensions = trustedPlugins.editors;
    const suggestions = trustedPlugins.suggestions;
    if (!analyze.length && !complete.length && !keybindings.length && !marks.length && !extensions.length && !suggestions.length) return;
    const alive = (plugin: InstalledPlugin, signal: AbortSignal) => () =>
      !signal.aborted && model.vault === vault && community.hasPermission(plugin, vault.root, 'editor:read');
    return {
      keybindings, marks, extensions, suggestions,
      analyze: analyze.length ? async (input, signal) => {
        if (utf8Size(input.markdown) > 256 * 1024) return [];
        return Promise.all(analyze.map(async (plugin) => ({
          name: plugin.manifest.name,
          analysis: await community.run(plugin, { kind: 'analyze', ...input }, alive(plugin, signal)).catch(() => null),
          canFix: () => alive(plugin, signal)() && community.hasPermission(plugin, vault.root, 'editor:quick-fix'),
        })));
      } : undefined,
      complete: complete.length ? async (input, signal) => {
        if (utf8Size(input.markdown) > 256 * 1024) return [];
        return Promise.all(complete.map((plugin) =>
          community.run(plugin, { kind: 'complete', ...input }, alive(plugin, signal)).catch(() => null)));
      } : undefined,
    };
  });
  const communityRenderer = $derived.by((): PluginMarkdownRenderer | undefined => {
    const vault = model.vault;
    const plugins = activeCommunity.filter((plugin) => plugin.manifest.renderers?.length && vault && community.hasPermission(plugin, vault.root, 'vault:read'));
    if (!vault || !plugins.length) return;
    return async (reference, mode, path, text, signal, interaction) => {
      const [id, renderer] = reference.split('/');
      const plugin = plugins.find(({ manifest }) => manifest.id === id && manifest.renderers?.some((entry) => entry.id === renderer && entry.kind === mode));
      if (!plugin) return null;
      const started = community.performance.now();
      const view = await community.run(plugin, { kind: 'render', renderer, mode, path, text, interaction },
        () => !signal.aborted && model.vault === vault && community.hasPermission(plugin, vault.root, 'vault:read'));
      return view && { ...view, onrender: () => community.performance.firstRender(id, 'Sandbox', started) };
    };
  });
  const toolbarPlugins = $derived(activeCommunity.flatMap((plugin) => (plugin.manifest.toolbar ?? []).flatMap((entry) => {
    const contribution = (entry.kind === 'panel' ? plugin.manifest.panels : plugin.manifest.commands)?.find(({ id }) => id === entry.id);
    return contribution ? [{ plugin, kind: entry.kind, contribution, location: entry.location ?? 'workspace' }] : [];
  })));
  const postprocessMarkdown = $derived.by(() => {
    const vault = model.vault;
    if (!vault) return;
    const plugins = activeCommunity.filter((plugin) => plugin.manifest.postprocess
      && community.hasPermission(plugin, vault.root, 'markdown:postprocess'));
    if (!plugins.length) return;
    return async (path: string, html: string, signal: AbortSignal) => {
      const { sanitizeMarkdown } = await import('./lib/markdown');
      let current = html;
      for (const plugin of plugins) {
        const alive = () => !signal.aborted && model.vault === vault
          && community.hasPermission(plugin, vault.root, 'markdown:postprocess');
        if (!alive() || utf8Size(current) > 256 * 1024) continue;
        try {
          const next = await community.run(plugin, { kind: 'postprocess', path, html: current }, alive);
          if (next !== null && alive()) current = sanitizeMarkdown(next);
        } catch { /* Preserve the last successfully rendered markup. */ }
      }
      return current;
    };
  });
  const dockedCommunity = $derived.by(() => {
    const docks: Partial<Record<CommunityDockSide, CommunityPanelSession>> = {};
    for (const side of ['left', 'right'] as const) {
      const selected = communityDocks[side];
      if (!selected || selected.project !== vaultKey) continue;
      const plugin = activeCommunity.find(({ manifest }) => manifest.id === selected.plugin);
      const panel = plugin?.manifest.panels?.find(({ id, dock }) => id === selected.panel && dock === side);
      if (plugin && panel) docks[side] = makeCommunityPanel(plugin, panel, () => communityDocks[side] === selected);
    }
    return docks;
  });
  let lifecycleVault: typeof model.vault;
  const lifecycleOpened = new Map<string, { focused: string; visible: Set<string> }>();
  $effect(() => {
    const vault = model.vault;
    const path = activePath;
    const plugins = activeCommunity;
    if (model.busy) return;
    const visible = new Set(panes.map(({ active }) => active).filter((active) => model.documents.has(active)));
    untrack(() => {
      if (lifecycleVault !== vault) {
        lifecycleVault = vault;
        lifecycleOpened.clear();
      }
      if (!vault) return;
      const identities = new Set<string>();
      for (const plugin of plugins) {
        const identity = `${plugin.manifest.id}:${plugin.sha256}`;
        identities.add(identity);
        const previous = lifecycleOpened.get(identity);
        if (!community.hasPermission(plugin, vault.root, 'vault:read')) continue;
        if (!previous) void runLifecycle(plugin, vault, { type: 'project-open' });
        const opened = new Set([...visible].filter((path) => !previous?.visible.has(path)));
        if (path && path !== previous?.focused) opened.add(path);
        for (const path of opened) void runLifecycle(plugin, vault, { type: 'note-open', path });
        lifecycleOpened.set(identity, { focused: path, visible });
      }
      for (const identity of lifecycleOpened.keys()) if (!identities.has(identity)) lifecycleOpened.delete(identity);
    });
  });
  function notifyPluginFiles(vault: NonNullable<typeof model.vault>, changes: readonly PluginVaultChange[]) {
    if (vault !== model.vault) return;
    for (const plugin of activeCommunity) {
      void runLifecycle(plugin, vault, { type: 'files-changed' });
      if (plugin.manifest.events?.includes('vault-change')) {
        for (let offset = 0; offset < changes.length; offset += 32) {
          void runLifecycle(plugin, vault, { type: 'vault-change', changes: changes.slice(offset, offset + 32) });
        }
      }
    }
  }
  const pendingPluginFiles = new Map<NonNullable<typeof model.vault>, PluginFileChange[]>();
  function logPluginFile(vault: NonNullable<typeof model.vault>, change: Omit<PluginFileChange, 'origin'>) {
    if (vault === model.vault) refreshGitChanges?.();
    if (!activeCommunity.some((plugin) => community.hasPermission(plugin, vault.root, 'vault:read'))) return;
    let pending = pendingPluginFiles.get(vault);
    if (!pending) {
      pending = [];
      pendingPluginFiles.set(vault, pending);
      queueMicrotask(() => {
        const changes = pendingPluginFiles.get(vault) ?? [];
        pendingPluginFiles.delete(vault);
        void model.recovery.appendPluginFiles(vault.root, changes).then((committed) => notifyPluginFiles(vault, committed)).catch(() => {});
      });
    }
    pending.push({ ...change, origin: 'lode' });
  }
  model.onPluginFileChange = logPluginFile;
  model.onPluginEvent = (vault, event) => {
    if (event.type === 'file-create' || event.type === 'file-restore') {
      logPluginFile(vault, { operation: event.type === 'file-create' ? 'create' : 'restore', path: event.path, kind: event.kind });
    } else if (event.type === 'note-trash' || event.type === 'note-save') {
      logPluginFile(vault, { operation: event.type === 'note-trash' ? 'trash' : 'modify', path: event.path, kind: 'note' });
    } else if (event.type === 'note-rename') {
      logPluginFile(vault, { operation: 'move', path: event.path, previousPath: event.previousPath, kind: 'note' });
    }
    if (vault === model.vault && !community.backgroundWrites) for (const plugin of activeCommunity) void runLifecycle(plugin, vault, event);
  };
  $effect(() => {
    const vault = model.vault;
    if (!vault || !activeCommunity.some((plugin) => community.hasPermission(plugin, vault.root, 'vault:read'))) return;
    const controller = new AbortController();
    let first = true;
    let timer: ReturnType<typeof setTimeout>;
    const scan = async () => {
      try {
        if (!model.busy && !document.hidden) {
          const snapshot = await vault.pluginFileSnapshot(controller.signal);
          if (!controller.signal.aborted) {
            const changes = await model.recovery.appendPluginFiles(vault.root, [], snapshot);
            if (!controller.signal.aborted && (changes.length || first)) notifyPluginFiles(vault, changes);
            first = false;
          }
        }
      } catch { /* Retry without recording a partial snapshot. */ }
      finally { if (!controller.signal.aborted) timer = setTimeout(scan, 5000); }
    };
    timer = setTimeout(scan, 0);
    return () => { controller.abort(); clearTimeout(timer); };
  });
  model.observesPluginEvent = (type) => !!vaultKey && !community.backgroundWrites && activeCommunity.some((plugin) =>
    plugin.manifest.events?.includes(type) && community.hasPermission(plugin, vaultKey!, 'vault:read'));
  model.onPluginProjectClose = async (vault) => {
    if (!pluginsReady) return;
    const closing = AbortSignal.timeout(2250);
    await Promise.race([
      Promise.all(community.forProject(vault.root).map((plugin) => runLifecycle(plugin, vault, { type: 'project-close' }, () => !closing.aborted))),
      new Promise<void>((resolve) => closing.addEventListener('abort', () => resolve(), { once: true })),
    ]);
  };
  $effect(() => {
    const project = vaultKey;
    const docks: Partial<Record<CommunityDockSide, CommunityDock>> = {};
    if (!project) { communityDocks = docks; return; }
    try {
      const saved: Partial<Record<CommunityDockSide, CommunityDock>> = JSON.parse(localStorage.getItem(`lode.community-docks.v1:${project}`) ?? '{}');
      for (const side of ['left', 'right'] as const) {
        const dock = saved?.[side];
        if (dock?.project === project && typeof dock.plugin === 'string' && typeof dock.panel === 'string') docks[side] = dock;
      }
    } catch { /* A malformed or unavailable preference leaves the docks closed. */ }
    communityDocks = docks;
    return () => community.stopWatching();
  });
  const hasCommunityPasteTransform = $derived(community.forProject(vaultKey).some((plugin) => plugin.manifest.pasteTransform));
  const pasteTransform = $derived(cleanPasteEnabled || hasCommunityPasteTransform ? applyPasteTransforms : undefined);
  const templateFolder = $derived(templateFolderPath(model.entries));
  const attachmentTemplateFolder = $derived(`${templateFolder}/Attachments`);
  const sharedTemplates = $derived.by(() => {
    if (!library) return new Map<string, string>();
    const local = new Set(model.entries.map(entry => entry.path.toLowerCase()));
    return new Map(Object.entries(library.data.templates).flatMap(([name, text]) => {
      const path = templateFolder + '/' + name;
      return local.has(path.toLowerCase()) ? [] : [[path, text] as const];
    }));
  });
  const availableTemplates = $derived([...templatePaths(model.entries, templateFolder), ...sharedTemplates.keys()]);
  const slashTemplates = $derived(availableTemplates.flatMap(path => {
    const shortcut = slashTemplate(sharedTemplates.get(path) ?? model.noteSourceSnapshot(path) ?? '')?.shortcut;
    return shortcut ? [{ path, shortcut }] : [];
  }));
  const creatingNote = $derived(currentModal === 'new' || currentModal === 'new-folder-note');
  const newNoteDefaultTemplate = $derived(creatingNote ? folderTemplatePath(availableTemplates, templateFolder, newNoteFolder) : undefined);
  const folderNotes = $derived(treePreferences.folderNotes ? indexFolderNotes(model.entries) : undefined);
  const containingFolderNote = $derived.by(() => {
    const folder = parentPath(activeItem);
    const note = folderNotes?.get(folder);
    return note?.path === activeItem ? folderNotes?.get(parentPath(folder)) : note;
  });
  const hiddenFolders = $derived(new Set(treePreferences.hidden));
  const hasHiddenNotes = $derived(treePreferences.hidden.some(isMarkdown));
  const visibleTree = $derived(showHiddenFolders || !hiddenFolders.size ? model.entries : model.entries.filter(({ path }) => !hiddenInTree(path)));
  const previewFolder = $derived(previewOpen && visibleTree.some(({ path, kind }) => kind === 'folder' && path === folderPreview?.path)
    ? folderPreview!.path : '');
  const folderSorting = $derived(new Map(Object.entries(treePreferences.folders)));
  const dateTreeSort = (sort: FolderSort) => sort.startsWith('modified-') || sort.startsWith('created-');
  const datedTreeEntries = $derived.by(() => model.vault && model.entries.filter(({ path, kind }) =>
    kind !== 'folder' && dateTreeSort(folderSorting.get(parentPath(path))?.sort ?? treePreferences.sort)));
  let treeDates = $state.raw<{ vault: NonNullable<typeof model.vault>; byPath: Map<string, SearchDocument> }>();
  const treeEntries = $derived.by(() => {
    if (!model.vault || !datedTreeEntries?.length) return visibleTree;
    const dates = treeDates?.vault === model.vault ? treeDates.byPath : undefined;
    return visibleTree.map((entry) => {
      if (!dateTreeSort(folderSorting.get(parentPath(entry.path))?.sort ?? treePreferences.sort)) return entry;
      return { ...entry,
        modifiedAt: model.documents.get(entry.path)?.lastSavedAt ?? dates?.get(entry.path)?.modifiedAt ?? entry.modifiedAt,
        createdAt: dates?.get(entry.path)?.createdAt ?? entry.createdAt,
      };
    });
  });
  $effect(() => {
    const vault = model.vault;
    if (!vault || !datedTreeEntries?.length) { treeDates = undefined; return; }
    void model.fileMetadataRevision;
    const request = new AbortController();
    void model.searchDatedCorpus(datedTreeEntries, request.signal).then((dated) => {
      if (!request.signal.aborted) treeDates = { vault, byPath: new Map(dated.map((entry) => [entry.path, entry])) };
    }).catch((error) => { if (!request.signal.aborted) uiError = message(error); });
    return () => request.abort();
  });
  const moveDestinations = $derived.by(() => {
    const folders = model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path);
    const folderSources = folders.filter((path) => movePaths.includes(path));
    return folders.filter((path) => !folderSources.some((source) => folderContains(source, path))).sort((a, b) => a.localeCompare(b));
  });
  const batchFilePaths = $derived(selectedFiles?.size ? [...selectedFiles] : activeItem ? [activeItem] : []);
  const selectedEntries = $derived(selectedFiles?.size ? model.entries.filter(({ path }) => selectedFiles?.has(path)) : []);
  const selectedMarkdownPaths = $derived(selectedEntries.filter(({ kind }) => kind === 'note').map(({ path }) => path));
  const movePreview = $derived.by(() => {
    if (currentModal !== 'move' && currentModal !== 'rename-pattern' && currentModal !== 'archive-files') return;
    const entries = model.entries;
    let requested = new Map<string, string>();
    let createArchive = false;
    try {
      if (currentModal === 'rename-pattern') {
        if (!renamePattern.trim()) return;
        requested = planPatternRename(movePaths, renamePattern);
      } else {
        let folder = moveFolder;
        if (currentModal === 'archive-files') {
          const entry = entries.find(({ path }) => path.toLowerCase() === projectArchiveFolder.toLowerCase());
          if (entry && entry.kind !== 'folder') throw new Error(t('A file already uses the Archive path.'));
          folder = entry?.path ?? projectArchiveFolder;
          createArchive = !entry;
        }
        requested = new Map(movePaths.map((path) => [path, folder ? `${folder}/${fileName(path)}` : fileName(path)]));
        if (moveOwner && moveAttachments && folder !== parentPath(moveOwner)) {
          if (!exclusiveFiles) return;
          for (const path of exclusiveFiles) {
            if (parentPath(path) !== folder) requested.set(path, folder ? `${folder}/${fileName(path)}` : fileName(path));
          }
        }
      }
      const candidateEntries = createArchive ? [...entries, { path: projectArchiveFolder, kind: 'folder' as const }] : entries;
      const { moves } = planRelocation(candidateEntries, requested);
      return { requested, createArchive, count: moves.length, error: '' };
    } catch (failure) { return { requested, createArchive, count: 0, error: message(failure) }; }
  });
  const vaultWorkspaces = $derived(savedWorkspaces.filter(({ vault }) => vault === vaultKey));
  const existingWorkspace = $derived(vaultWorkspaces.find(({ name }) => name.toLowerCase() === workspaceName.trim().toLowerCase()));
  const projectBookmarks = $derived(bookmarks.filter((bookmark) => bookmark.vault === vaultKey));
  const currentBookmarks = $derived(projectBookmarks.filter((bookmark): bookmark is Bookmark => bookmark.kind !== 'group'));
  const savedProjectSearches = $derived(currentBookmarks.flatMap((bookmark) =>
    bookmark.kind === 'search' && bookmark.mode === 'vault' && bookmark.name
      ? [{ name: bookmark.name, query: bookmark.query, matchCase: Boolean(bookmark.matchCase) }] : []));
  const bookmarkIds = $derived(new Set(currentBookmarks.map(bookmarkId)));
  const bookmarkedSections = $derived(new Set(currentBookmarks.flatMap((bookmark) =>
    bookmark.kind === 'heading' && bookmark.path === activePath ? [bookmark.section] : [])));
  const activeBookmarked = $derived(Boolean(activeItem) && bookmarkIds.has(bookmarkId({ kind: 'file', path: activeItem })));
  let measuredNote = $state.raw<{ document: NoteDocument; metrics: ReturnType<typeof writingMetrics> }>();
  const detailedWritingStats = $derived(statusBar === 'detailed' && layout.statusWritingStats.some((stat) => stat !== 'readingTime'));
  const metrics = $derived(!note || statusBar === 'off' ? undefined : draftSnapshot.length < backgroundNoteLength
    ? writingMetrics(draftSnapshot, detailedWritingStats)
    : measuredNote?.document === note ? measuredNote?.metrics : undefined);
  $effect(() => {
    const document = note;
    const source = draftSnapshot;
    const mode = statusBar;
    const detailed = detailedWritingStats;
    untrack(() => { if (measuredNote?.document !== document) measuredNote = undefined; });
    if (!document || mode === 'off' || source.length < backgroundNoteLength) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void model.noteAnalysis.measure(source, detailed, controller.signal).then((metrics) => {
        if (!controller.signal.aborted) measuredNote = { document, metrics };
      }).catch(() => {
        if (!controller.signal.aborted) measuredNote = undefined;
      });
    }, 120);
    return () => { clearTimeout(timer); controller.abort(); };
  });
  const selectionSize = $derived((view === 'read' || view === 'split' ? currentUI.previewSelection : undefined)
    ?? (view !== 'read' && activeEditor ? currentUI.editorSelection : undefined));
  const statusWords = $derived(selectionSize?.words ?? metrics?.words);
  const saveStatus = $derived(note?.fileUnavailable ? t('File unavailable') : note?.outsideVersion !== undefined ? t('Review changes')
    : note?.exceedsSyncLimit ? t('Note over sync limit') : note?.saveError ? t('Save failed')
    : note?.saving ? t('Saving…') : note?.dirty ? t('Unsaved changes') : t('Saved'));
  const projectName = $derived(model.vault?.name ?? (desktop ? t('No project open') : t('Sample project')));
  const vaultStatus = $derived(model.indexing ? t('Indexing project…') : model.indexMisses
    ? t('{count} items could not be indexed', { count: model.indexMisses }) : projectName);
  const sections = $derived(note?.outline ?? []);
  const currentHeading = $derived(headingAtCursor(sections, currentUI.cursor));
  function headingAtCursor(sections: readonly Section[], cursor: number) {
    const next = sections.findIndex((section) => section.from > cursor);
    return (next === -1 ? sections.length : next) - 1;
  }
  function currentOutline(document = note) {
    if (!document) return [];
    return document.hasPendingSnapshot ? document.analysis?.outline ?? noteOutline(document.draft) : document.outline ?? [];
  }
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

  function leaveFocusMode() {
    if (!focusMode) return;
    drawer = focusMode.drawer;
    localGraphOpen = focusMode.localGraphOpen;
    focusMode = undefined;
  }

  async function toggleFocusMode() {
    if (focusMode) leaveFocusMode();
    else focusMode = { drawer, localGraphOpen };
    await tick();
    if (currentModal) return;
    if (focusMode || !drawer) focusNotePane(focusedPane);
    else if (drawer === 'details' && localGraphOpen) closeGraphButton?.focus();
    else if (drawer === 'details') focusSidebarTab();
    else document.getElementById(`tab-${layout.explorerTab}`)?.focus();
  }

  async function toggleDistractionFree() {
    if (distractionFree) return leaveDistractionFree();
    if (fullscreenPending || mobileApp || model.busy || !activeEditor || view === 'read') return;
    distractionBrowserFullscreen = !desktopWindow && Boolean(document.fullscreenElement);
    distractionFullscreen = !distractionBrowserFullscreen
      ? enterTemporaryFullscreen(document.documentElement, desktopWindow ? getCurrentWindow() : undefined).catch(() => undefined)
      : undefined;
    distractionFree = true;
    await tick();
    if (distractionFree && !currentModal) activeEditor?.focus();
  }

  async function leaveDistractionFree() {
    if (!distractionFree || fullscreenPending) return;
    fullscreenPending = true;
    try {
      const restore = await distractionFullscreen;
      await restore?.();
    } catch (error) {
      uiError = message(error);
    } finally {
      distractionFullscreen = undefined;
      distractionBrowserFullscreen = false;
      distractionFree = false;
      fullscreenPending = false;
    }
    await tick();
    if (!currentModal) focusNotePane(focusedPane);
  }

  function writingFullscreenChanged() {
    if (desktopWindow || !distractionFree) return;
    if (document.fullscreenElement) distractionBrowserFullscreen = true;
    else if (distractionBrowserFullscreen) void leaveDistractionFree();
  }

  function cycleReadingWidth() {
    const widths: ReadingWidth[] = ['narrow', 'standard', 'wide'];
    const readingWidth = widths[(widths.indexOf(layout.readingWidth) + 1) % widths.length];
    applyLayout({ ...layout, readingWidth });
    notify(t("Reading width set to {readingWidth}", { readingWidth }));
  }

  function applyPreset(preset: LayoutPreset) {
    localGraphOpen = false;
    drawer = undefined;
    temporaryDetailsTab = undefined;
    const next = layoutWithPreset(layout, preset);
    applyLayout(next);
    setPane(focusedPane, { ...pane, view: next.view });
  }

  function setView(view: NoteView) {
    currentUI.blockFocus = undefined;
    applyLayout({ ...layout, view });
    setPane(focusedPane, { ...pane, view });
  }

  function toggleNoteViewMenu(trigger: HTMLButtonElement) {
    const formattingShown = layout.formattingToolbar === 'shown';
    toggleButtonMenu(trigger, t('Note view'), [views.map(({ id, title }) => ({
      label: id === 'split' ? t('Source and preview') : title,
      checked: view === id,
      run: () => { if (!model.busy && note && view !== id) setView(id); },
    })), view === 'read' ? [{
      label: t('Sliding note panels'), checked: currentUI.slidingNotes, checkbox: true,
      run: toggleSlidingNotes,
    }] : !mobileApp && !singlePane ? [{
      label: t('Keep formatting toolbar visible'), checked: formattingShown, checkbox: true,
      run: () => applyLayout({ ...layout, formattingToolbar: formattingShown ? 'auto' : 'shown' }),
    }] : []]);
  }

  function toggleSlidingNotes() {
    if (!note || model.busy) return;
    const enable = view !== 'read' || !currentUI.slidingNotes;
    if (view !== 'read' && !setPluginPaneView(focusedPane, 'read')) return;
    currentUI.slidingNotes = enable;
  }

  function toggleButtonMenu(trigger: HTMLButtonElement, label: string, groups: ContextMenuItem[][], surface?: MenuSurface, row?: string) {
    if (menuRequest?.trigger === trigger) {
      menuRequest = undefined;
      trigger.focus({ preventScroll: true });
      return;
    }
    const { left, right, bottom } = trigger.getBoundingClientRect();
    const [start, end] = language.rtl ? [right, left] : [left, right];
    menuRequest = {
      x: surface === 'formatting' ? start : end,
      y: bottom,
      label,
      trigger,
      groups,
      surface, row,
      restoreFocus: () => trigger.focus({ preventScroll: true }),
    };
  }

  function updateLayoutSettings(next: Layout) {
    if (next.view !== view) setPane(focusedPane, { ...pane, view: next.view });
    if (drawer && (!next.panels[drawer].visible || next.panels[drawer].autoHide !== layout.panels[drawer].autoHide)) drawer = undefined;
    applyLayout(next);
  }

  function updateCaret(next: Partial<CaretPreferences>) {
    caretPreferences = { ...caretPreferences, ...next };
    if (!saveActiveProjectSettings('caret')) saveCaretPreferences(caretPreferences);
  }

  function toolbarTooltip(label: string, command: string) {
    const key = shortcutLabel(keyboard, command);
    return key ? `${label} (${key})` : label;
  }

  function updateKeyboard(next: KeyboardSettings) {
    keyboard = next;
    if (!saveActiveProjectSettings('keyboard')) saveKeyboard(next);
  }

  $effect(() => keyboard.vim ? installVimMappings(keyboard.vimMappings) : undefined);

  function togglePanel(id: Panel) {
    if (focusMode) {
      leaveFocusMode();
      if (id === 'explorer' ? explorer : linksPanel) return;
    }
    if (id === 'details' && localGraphOpen) {
      localGraphOpen = false;
      if (!compact && !layout.panels.details.visible) return;
    }
    const dock = layout.panels[id];
    if (compact || (dock.visible && dock.autoHide)) drawer = drawer === id ? undefined : id;
    else applyLayout({ ...layout, panels: { ...layout.panels, [id]: { ...dock, visible: !dock.visible, autoHide: false } } });
  }

  function showPanel(id: Panel, next: Layout) {
    leaveFocusMode();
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
    if (distractionFree || compact || !drawer || !layout.panels[drawer].autoHide || currentModal || guidedTourOpen) return;
    const controls = drawer === 'explorer' ? '#toggle-project-sidebar, .vault-tabs' : '#toggle-note-sidebar';
    if (event.target instanceof Element && !event.target.closest(`#dock-${drawer}, ${controls}, .context-menu`)) drawer = undefined;
  }

  function dismissDrawer(event: KeyboardEvent) {
    if (distractionFree || event.key !== 'Escape' || !drawer || currentModal || guidedTourOpen) return;
    const panel = drawer;
    if (!compact && !layout.panels[panel].autoHide) return;
    const sidebar = panel === 'explorer' ? '#dock-explorer, .vault-tabs' : '#dock-details';
    if (document.activeElement?.closest(sidebar)) {
      document.getElementById(panel === 'explorer' ? 'toggle-project-sidebar' : 'toggle-note-sidebar')?.focus();
    }
    drawer = undefined;
  }

  function resizePanel(id: Panel, width: number) {
    layout = { ...layout, panels: { ...layout.panels, [id]: { ...layout.panels[id], width } } };
  }

  async function importProjectBookmarks() {
    const vault = model.vault;
    if (!vault || workspaceBusy || bookmarkImportBusy) return;
    bookmarkImportBusy = true;
    try {
      const bytes = vault.synced ? undefined : await vault.readAttachmentWithin(obsidianBookmarksPath, maxObsidianBookmarksBytes).catch(() => undefined);
      if (model.vault !== vault || workspaceBusy) return;
      const text = bytes
        ? new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        : await importSettingsFile('Obsidian bookmarks', maxObsidianBookmarksBytes, vault.synced ? undefined : vault.root);
      if (text === undefined || model.vault !== vault || workspaceBusy) return;
      const { entries, imported, duplicates, skipped } = importObsidianBookmarks(text, vault.root, bookmarks);
      if (imported) {
        saveBookmarks(entries);
        bookmarks = entries;
      }
      notify(t('{imported} bookmarks imported · {duplicates} already existed · {skipped} unsupported', { imported, duplicates, skipped }));
    } catch (error) {
      if (model.vault === vault) notify(t('Could not import Obsidian bookmarks. {reason}', { reason: message(error) }));
    } finally {
      bookmarkImportBusy = false;
    }
  }

  function toggleBookmark(target: BookmarkTarget) {
    const id = bookmarkId(target);
    const key = vaultKey;
    const exists = bookmarkIds.has(id);
    bookmarks = exists ? bookmarks.filter((bookmark) => bookmark.vault !== key || bookmarkId(bookmark) !== id)
      : [{ ...target, vault: key }, ...bookmarks];
    saveBookmarks(bookmarks);
    notify(exists ? t('Bookmark removed') : t('Bookmark added'));
  }

  function toggleActiveBookmark() {
    if (activeItem) toggleBookmark({ kind: 'file', path: activeItem });
  }

  function updateBookmarkGroup(title: string, group?: BookmarkGroup) {
    if (group && group.vault !== vaultKey) return;
    bookmarks = group ? bookmarks.map((entry) =>
      entry.kind === 'group' && entry.vault === vaultKey && entry.id === group.id ? { ...entry, title } : entry)
      : [...bookmarks, { kind: 'group', title, vault: vaultKey, id: crypto.randomUUID() }];
    saveBookmarks(bookmarks);
  }

  function removeBookmarkGroup(group: BookmarkGroup) {
    if (group.vault !== vaultKey) return;
    bookmarks = bookmarks.filter((entry) => entry !== group).map((entry) =>
      entry.vault === group.vault && entry.group === group.id ? { ...entry, group: group.group } : entry);
    saveBookmarks(bookmarks);
  }

  function moveBookmark(bookmark: BookmarkEntry, drop: BookmarkDrop) {
    if (bookmark.vault !== vaultKey || workspaceBusy) return;
    const next = moveBookmarkEntry(bookmarks, bookmark, drop);
    if (next === bookmarks) return;
    bookmarks = next;
    saveBookmarks(bookmarks);
  }

  function bookmarkCurrentBlock(cursor = currentUI.cursor) {
    if (!note || !activeEditor || model.busy || view === 'read') return;
    const source = note.draft;
    const block = noteBlockAt(source, cursor, () => `lode-${crypto.randomUUID()}`);
    if (!block) { notify(t('Place the cursor in a Markdown block to bookmark it')); return; }
    if (block.change && !activeEditor.applySourceChange(block.change, source)) return;
    const target: BookmarkTarget = { kind: 'block', path: activePath, block: block.block, title: block.title };
    if (!bookmarkIds.has(bookmarkId(target))) toggleBookmark(target);
    else notify(t('Block is already bookmarked'));
  }

  function focusMarkdownBlock(target: number | string, index = focusedPane) {
    const sourceNote = model.documents.get(panes[index]?.active);
    if (model.busy || !sourceNote) return;
    const source = sourceNote.draft;
    const block = withMarkdownSyntax(pluginSyntax, () => focusedMarkdownBlock(source, target));
    if (!block) { notify(t('Choose a Markdown block to focus')); return; }
    const ui = paneUI[index];
    if (readingFind?.ui === ui) readingFind = undefined;
    ui.blockFocus = { document: sourceNote, from: block.from, id: block.id, source };
    ui.editorSelection = ui.previewSelection = undefined;
    void tick().then(() => notePaneElement(index)?.querySelector<HTMLButtonElement>('.block-focus-toolbar button')?.focus());
  }

  function resolveBlockFocus(focus: BlockFocus) {
    const { document, from, id, source } = focus;
    if (id !== undefined || document.draft === source) {
      return withMarkdownSyntax(pluginSyntax, () => focusedMarkdownBlock(document.draft, id ?? from, listPattern));
    }
  }

  async function leaveBlockFocus(index = focusedPane, edit = false) {
    const ui = paneUI[index];
    const focus = ui.blockFocus;
    if (!focus) return;
    const block = resolveBlockFocus(focus);
    if (readingFind?.ui === ui) readingFind = undefined;
    ui.blockFocus = undefined;
    if (edit && (panes[index].view ?? layout.view) === 'read') setPane(index, { ...panes[index], view: 'live' });
    if (block) {
      ui.heading = { from: block.from, block: block.id };
      ui.cursor = block.from;
    }
    await tick();
    focusNotePane(index);
  }

  function copyFocusedBlock(index: number, focus: BlockFocus) {
    const sourceNote = focus.document;
    const ui = paneUI[index];
    if (model.busy || model.managingFiles || ui.blockFocus !== focus || model.documents.get(sourceNote.active) !== sourceNote) return;
    const current = resolveBlockFocus(focus);
    if (!current) return;
    if (current.id !== undefined) return copyNoteLink(sourceNote.active, `^${current.id}`);
    const source = sourceNote.draft;
    const link = withMarkdownSyntax(pluginSyntax, () => noteBlockAt(source, current.from, () => `lode-${crypto.randomUUID()}`));
    if (!link?.change) { notify(t('Add a block ID to link to this block')); return; }
    const { from, to, insert } = link.change;
    const editor = ui.editor ?? paneUI.find((other, position) => panes[position]?.active === sourceNote.active && other.editor)?.editor;
    if (editor) {
      if (!editor.applySourceChange(link.change, source)) return;
    } else sourceNote.change(source.slice(0, from) + insert + source.slice(to));
    ui.blockFocus = { ...focus, id: link.block, source: sourceNote.draft };
    return copyNoteLink(sourceNote.active, `^${link.block}`);
  }

  async function openBookmark(bookmark: Bookmark) {
    if (bookmark.vault !== vaultKey || model.busy) return;
    if (bookmark.kind === 'search') {
      if (bookmark.mode === 'vault') {
        await openSearchTab({ query: bookmark.query, blocks: false, matchCase: Boolean(bookmark.matchCase) });
      } else await openPalette('notes', bookmark.query);
      return;
    }
    if (bookmark.kind === 'folder') {
      if (!model.entries.some(({ path, kind }) => path === bookmark.path && kind === 'folder')) {
        notify(t('Bookmarked folder is missing. Refresh the project if it was restored.'));
        return;
      }
      revealInFiles(bookmark.path, 'folder');
      await focusFiles(bookmark.path);
      return;
    }
    if (bookmark.kind === 'graph' || bookmark.kind === 'local-graph') {
      const unavailable = graphBookmarkUnavailable(bookmark);
      if (unavailable) { notify(unavailable); return; }
      if (bookmark.kind === 'graph') {
        const viewer = trustedPlugins.graphBookmarkViewers.find(({ project }) => project === vaultKey);
        try { await viewer?.open(bookmark); }
        catch (error) { if (vaultKey === bookmark.vault) notify(message(error)); }
      } else if (await openFileTab(bookmark.path) && vaultKey === bookmark.vault && activePath === bookmark.path) {
        await showLocalGraph();
      }
      return;
    }
    const entry = model.entries.find(({ path, kind }) => path === bookmark.path && kind !== 'folder');
    if (!entry) { notify(t('Bookmarked file is missing. Refresh the project if it was restored.')); return; }
    await select(entry);
    const selected = activeItem === entry.path;
    if (!selected || vaultKey !== bookmark.vault) return;
    if (compact) drawer = undefined;
    await jumpToResultLocation(entry.path, focusedPane, bookmarkResult(bookmark)?.location);
  }

  function displayTheme(next: ThemePreferences) {
    theme = next;
  }

  function updateTheme(next: ThemePreferences) {
    const previous = theme;
    displayTheme(next);
    if (!activeProjectSettings || projectSettingsSession?.vault !== model.vault) {
      saveTheme(next);
      return;
    }
    if (next.headings !== previous.headings || next.styleSettings !== previous.styleSettings ||
        next.workspaceStylePresets !== previous.workspaceStylePresets) {
      const profile = loadTheme();
      saveTheme({ ...profile, headings: next.headings, styleSettings: next.styleSettings,
        workspaceStylePresets: next.workspaceStylePresets });
    }
    if (JSON.stringify(projectAppearance(next)) !== JSON.stringify(projectAppearance(previous))) saveActiveProjectSettings('appearance');
  }

  function updateSearchBookmark(previous: SearchBookmark, next: SearchBookmark) {
    bookmarks = bookmarks.map((entry) => entry === previous ? next : entry);
    saveBookmarks(bookmarks);
  }

  function projectSettingsSnapshot(): ProjectSettings {
    return {
      appearance: projectAppearance(theme), caret: caretPreferences, keyboard, links: model.linkSettings,
      newNoteFrontmatter: model.newNoteFrontmatter, orderedLists, imageAlignment, autoCloseMarkdown,
      showPasteOptions, newFootnotePlacement, showFootnotePrompt, tree: projectTree(treePreferences),
    };
  }

  function profileProjectSettings(): ProjectSettings {
    return {
      appearance: projectAppearance(loadTheme()), caret: loadCaretPreferences(), keyboard: loadKeyboard(),
      links: loadLinkSettings(), newNoteFrontmatter: loadNewNoteFrontmatter(), orderedLists: loadOrderedListSettings(),
      imageAlignment: loadImageAlignment(), autoCloseMarkdown: loadEnabledPreference(autoCloseMarkdownKey, true),
      showPasteOptions: loadEnabledPreference(pasteOptionsStorageKey, true),
      newFootnotePlacement: loadNewFootnotePlacement(), showFootnotePrompt: loadEnabledPreference(footnotePromptKey, true),
    };
  }

  function applyProjectSettings(settings = profileProjectSettings()) {
    displayTheme({ ...loadTheme(), ...settings.appearance });
    caretPreferences = settings.caret;
    keyboard = settings.keyboard;
    model.updateLinkSettings(settings.links, false);
    model.updateNewNoteFrontmatter(settings.newNoteFrontmatter, false);
    orderedLists = settings.orderedLists;
    imageAlignment = settings.imageAlignment;
    autoCloseMarkdown = settings.autoCloseMarkdown;
    showPasteOptions = settings.showPasteOptions;
    newFootnotePlacement = settings.newFootnotePlacement;
    showFootnotePrompt = settings.showFootnotePrompt;
    treePreferences = { ...loadTreePreferences(vaultKey), ...settings.tree };
    pruneSelection(visibleTree);
  }

  function useDeviceSettings(profile: boolean) {
    useProfileSettings = profile;
    saveEnabledPreference(`lode.project-profile-settings.v1:${vaultKey}`, profile);
    applyProjectSettings(activeProjectSettings);
  }

  async function readProjectSettings(vault: DesktopVault) {
    const session = projectSettingsSession;
    if (!session || session.vault !== vault || session.pending) return;
    const request = ++session.read;
    const current = () => projectSettingsSession === session && request === session.read && model.vault === vault;
    try {
      const text = await vault.readProjectSettings();
      if (!current()) return;
      if (text !== session.text) {
        const settings = text === undefined ? undefined : decodeProjectSettings(text);
        session.text = text;
        projectSettings = settings;
        if (!useProfileSettings) applyProjectSettings(activeProjectSettings);
      }
      projectSettingsReady = true;
      projectSettingsReadError = '';
    } catch (error) {
      if (!current()) return;
      projectSettingsReady = false;
      projectSettingsReadError = `${t('Could not read project settings.')} ${message(error)}`;
    }
  }

  function queueProjectSettings(changes: Partial<ProjectSettings>) {
    const session = projectSettingsSession;
    if (!session || session.vault !== model.vault || !projectSettingsReady) return;
    session.read++;
    projectSettingsWriting = true;
    projectSettingsSaveError = '';
    session.failed = false;
    const pending = (session.pending ?? Promise.resolve()).then(async () => {
      if (session.failed) return;
      const text = encodeProjectSettings(changes, session.text);
      if (text === session.text) return;
      const settings = decodeProjectSettings(text);
      await session.vault.writeProjectSettings(session.text, text);
      const created = session.text === undefined;
      session.text = text;
      if (projectSettingsSession === session && model.vault === session.vault) {
        projectSettings = settings;
        if (created && !useProfileSettings) applyProjectSettings(settings);
      }
    }).catch((error: unknown) => {
      session.failed = true;
      if (projectSettingsSession !== session || model.vault !== session.vault) return;
      projectSettingsSaveError = `${t('Could not save project settings.')} ${message(error)}`;
      notify(projectSettingsSaveError);
      if (activeProjectSettings) applyProjectSettings(activeProjectSettings);
    }).finally(() => {
      if (session.pending !== pending) return;
      session.pending = undefined;
      if (projectSettingsSession !== session || model.vault !== session.vault) return;
      projectSettingsWriting = false;
      void readProjectSettings(session.vault);
    });
    session.pending = pending;
  }

  function saveActiveProjectSettings(key: keyof ProjectSettings) {
    if (!activeProjectSettings || projectSettingsSession?.vault !== model.vault) return false;
    if (!projectSettingsReady) {
      applyProjectSettings(activeProjectSettings);
      notify(projectSettingsError);
      return true;
    }
    // Other settings can have device-specific defaults or contain values this
    // version only partially understands. Leave their on-disk values alone.
    if (!projectSettings && library?.defaults) {
      const storageKey = 'lode.library-overrides.v1:' + vaultKey;
      const changes = { ...JSON.parse(localStorage.getItem(storageKey) ?? '{}'), [key]: projectSettingsSnapshot()[key] };
      localStorage.setItem(storageKey, JSON.stringify(changes));
      library = { ...library, defaults: { ...library.defaults, [key]: changes[key] } };
    } else queueProjectSettings({ [key]: projectSettingsSnapshot()[key] });
    return true;
  }

  function updatePerformance<K extends PerformanceSetting>(setting: K, value: PerformanceSettings[K]) {
    performanceSettings = { ...performanceSettings, [setting]: value };
    savePerformanceSetting(setting, value);
  }

  async function updateGraphics(enabled?: boolean) {
    if (graphicsPending) return;
    const previous = graphics;
    if (previous && enabled !== undefined) graphics = { ...previous, enabled };
    graphicsPending = true;
    graphicsError = '';
    try {
      graphics = await invoke<NonNullable<typeof graphics>>('graphics_settings', { enabled });
    } catch (error) {
      graphics = previous;
      graphicsError = message(error);
    } finally {
      graphicsPending = false;
    }
  }

  function settingsSnapshot(): SettingsSnapshot {
    const vaults = new Set([...storedTreeVaults(), vaultKey]);
    const { caret, keyboard, links, newNoteFrontmatter, orderedLists, imageAlignment, autoCloseMarkdown, showPasteOptions,
      newFootnotePlacement, showFootnotePrompt } = activeProjectSettings ? profileProjectSettings() : projectSettingsSnapshot();
    return {
      interfaceLanguage: language.preference,
      appearance: activeProjectSettings ? loadTheme() : theme, layout, caret, keyboard, links, newNoteFrontmatter,
      orderedLists, imageAlignment, autoCloseMarkdown, showPasteOptions, newFootnotePlacement, showFootnotePrompt, contextMenu: contextMenuMode,
      ...performanceSettings, closeToTray, minimizeToTray, previewTablePastes, namePastedImages, backups: model.backupSettings,
      fileTrees: [...vaults].map((vault) => ({ vault, preferences: vault === vaultKey && !activeProjectSettings ? treePreferences : loadTreePreferences(vault) })),
      bookmarks, workspaces: savedWorkspaces, recentVaults,
    };
  }

  function applyImportedSettings(settings: SettingsSnapshot) {
    storeSettings(settings);
    if (settings.interfaceLanguage !== undefined) loadInterfaceLanguage();
    displayTheme(settings.appearance);
    drawer = undefined;
    layout = settings.layout;
    temporaryDetailsTab = undefined;
    activeWorkspace = undefined;
    setPane(focusedPane, { ...pane, view: layout.view });
    caretPreferences = settings.caret;
    keyboard = settings.keyboard;
    orderedLists = settings.orderedLists;
    imageAlignment = settings.imageAlignment;
    contextMenuMode = settings.contextMenu;
    performanceSettings = normalizePerformanceSettings(settings);
    closeToTray = settings.closeToTray;
    minimizeToTray = settings.minimizeToTray;
    showPasteOptions = settings.showPasteOptions;
    autoCloseMarkdown = settings.autoCloseMarkdown;
    namePastedImages = settings.namePastedImages;
    previewTablePastes = settings.previewTablePastes;
    newFootnotePlacement = settings.newFootnotePlacement;
    showFootnotePrompt = settings.showFootnotePrompt;
    model.updateBackupSettings(settings.backups, false);
    model.updateLinkSettings(settings.links, false);
    model.updateNewNoteFrontmatter(settings.newNoteFrontmatter, false);
    bookmarks = settings.bookmarks;
    savedWorkspaces = settings.workspaces;
    recentVaults = settings.recentVaults;
    treePreferences = loadTreePreferences(vaultKey);
    if (activeProjectSettings) applyProjectSettings(activeProjectSettings);
    pruneSelection(visibleTree);
  }

  async function confirmSettingsImport(settings: SettingsSnapshot) {
    const lowerRetention = settings.backups.small.copies < model.backupSettings.small.copies ||
      settings.backups.large.copies < model.backupSettings.large.copies;
    const shorterAge = shortensSnapshotRetention(settings.backups.retentionDays, model.backupSettings.retentionDays);
    const warning = t('Replace settings, bookmarks, saved workspaces, and recent projects?') +
      (model.vault && lowerRetention ? ' ' + t('Lower copy limits delete older automatic backups in this project.') : '') +
      (shorterAge ? ' ' + t('Older local recovery snapshots will be permanently deleted as you use each project.') : '');
    return confirm(warning, { title: t('Import settings'), kind: 'warning', okLabel: t('Import'),
      cancelLabel: isSettingsPage(currentModal) ? t('Back to settings') : undefined });
  }

  async function transferSettings(kind: SettingsFileKind, action: 'import' | 'export') {
    if (settingsTransferBusy) return;
    const inline = Boolean(currentModal);
    const report = (status: string) => {
      if (inline) settingsTransferStatus = status;
      else notify(status);
    };
    settingsTransferBusy = true;
    settingsTransferStatus = '';
    if (inline) modalError = '';
    else uiError = '';
    const isTheme = kind === 'theme';
    try {
      if (action === 'export') {
        const text = kind === 'theme' ? encodeTheme(theme, activeStyle?.id === theme.styles[theme.mode] ? themeDefaults : undefined) : encodeSettings(settingsSnapshot());
        const result = await exportSettingsFile(kind, text);
        if (result) report(typeof result === 'string' ? result : isTheme ? t('Theme exported') : t('Settings exported'));
        return;
      }
      const text = await importSettingsFile(kind);
      if (text === undefined) return;
      if (kind === 'theme') {
        styleManager.stopWatch();
        const imported = decodeTheme(text);
        if (activeProjectSettings) updateTheme({ ...theme, ...imported, presets: {}, styles: {} });
        else displayTheme(storeImportedTheme(theme, imported));
      } else {
        const settings = decodeSettings(text);
        if (!(await confirmSettingsImport(settings))) return;
        applyImportedSettings(settings);
      }
      report(isTheme ? t('Theme imported') : t('Settings imported'));
    } catch (error) {
      const values = { reason: message(error) };
      const issue = action === 'import'
        ? isTheme ? t('Could not import theme. {reason}', values) : t('Could not import settings. {reason}', values)
        : isTheme ? t('Could not export theme. {reason}', values) : t('Could not export settings. {reason}', values);
      if (inline) modalError = issue;
      else uiError = issue;
    } finally {
      settingsTransferBusy = false;
    }
  }

  $effect(() => {
    const mode = theme.mode;
    if (desktopWindow) void getCurrentWindow().setTheme(mode).catch(() => undefined);
  });

  $effect(() => {
    const vault = model.vault;
    syncIssue = '';
    desktopSyncRound = undefined;
    if (!desktopWindow || !syncBeta || !vault) return;
    let stopped = false;
    let running = false;
    let changed = false;
    let retry = 1200;
    let failed = false;
    let syncStatus: 'complete' | 'error' | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const sync = async () => {
      if (stopped) return;
      running = true;
      changed = false;
      let delay = 1200;
      if (!model.busy && !model.managingFiles && !resolvingConflict) {
        try {
          const round = await invoke<SyncRound | null>('lode_sync_project', { action: { type: 'tick', root: vault.root } });
          if (!stopped) {
            const previous = desktopSyncRound?.activity;
            if (previous && round?.activity?.projectId === previous.projectId) {
              round.activity.lastSuccess = Math.max(previous.lastSuccess ?? 0, round.activity.lastSuccess ?? 0) || null;
            }
            desktopSyncRound = round ?? undefined;
            realtimeProject = round?.active ? round.activity?.projectId : undefined;
            updateRealtime();
            if (round?.changed) void readProjectSettings(vault);
          }
          if (round?.issue) throw round.issue;
          retry = 1200;
          failed = false;
          delay = round?.more ? 1200 : document.hidden ? 60_000 : round?.active ? 12_000 : 30_000;
          if (!stopped) {
            if (round?.active && (syncStatus !== 'complete' || round.changed)) {
              model.onPluginEvent?.(vault, { type: 'sync', status: 'complete', changed: round.changed });
            }
            syncStatus = round?.active ? 'complete' : undefined;
            syncIssue = '';
          }
        } catch (error) {
          retry = Math.min(15_000, retry * 2);
          failed = true;
          delay = retry;
          if (!stopped) {
            if (syncStatus !== 'error') model.onPluginEvent?.(vault, { type: 'sync', status: 'error' });
            syncStatus = 'error';
            syncIssue = message(error);
          }
        }
      }
      running = false;
      if (!stopped) timer = setTimeout(sync, changed && !failed ? 0 : delay);
    };
    const wake = () => {
      changed = true;
      if (!running && !failed) {
        clearTimeout(timer);
        timer = setTimeout(sync, 0);
      }
    };
    const unsubscribe = vault.onLocalWrite(wake);
    let realtimeProject: string | undefined;
    const realtime = syncRealtime(wake);
    const updateRealtime = () => realtime(navigator.onLine && realtimeProject ? [realtimeProject] : []);
    const reconnect = () => {
      retry = 1200;
      failed = false;
      updateRealtime();
      wake();
    };
    const resume = () => { if (!document.hidden) reconnect(); };
    wakeDesktopSync = reconnect;
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', updateRealtime);
    document.addEventListener('visibilitychange', resume);
    timer = setTimeout(sync, 0);
    return () => {
      stopped = true;
      wakeDesktopSync = () => {};
      unsubscribe();
      realtime([]);
      clearTimeout(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', updateRealtime);
      document.removeEventListener('visibilitychange', resume);
    };
  });

  $effect(() => {
    if (!mobileApp || !syncBeta) return;
    const sync = startMobileSync((round) => {
      if (round.projects?.length) mobileSyncProgress = round.projects;
      mobileSyncIssue = round.projects?.length ? '' : round.issue ?? '';
      if (round.changed) {
        mobileSyncGeneration += 1;
        if (model.vault?.synced) void refresh();
      }
      if (round.recovered) {
        mobileSyncRecovered += 1;
        if (model.vault?.synced) notify(t('Sync saved both edits. Look for the recovered note in your project.'));
      }
    });
    wakeMobileSync = sync.wake;
    return sync.stop;
  });

  $effect(() => {
    if (!mobileApp || !syncBeta || currentModal !== 'recent-vaults') return;
    let stale = false;
    void listMobileSyncProjects().then(async (projects) => {
      if (stale) return;
      mobileSyncedProjects = projects;
      if (!projects.length) return;
      const refreshed = await refreshMobileSyncProjectNames();
      if (!stale && refreshed) mobileSyncedProjects = refreshed;
    }).catch(() => {});
    return () => { stale = true; };
  });

  $effect(() => {
    const vault = model.vault;
    if (vault?.synced) return vault.onLocalWrite((conflict) => {
      if (conflict) void refresh();
      wakeMobileSync();
    });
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

  $effect(() => {
    if (trayReady) void invoke('set_tray_preferences', { closeToTray, minimizeToTray }).catch((error) => { uiError = message(error); });
  });

  async function closeDesktopWindow(allowTray: boolean, restartForUpdate = false) {
    if (recordingPhase) {
      notify(t('Finish the audio recording before closing Lode.'));
      return;
    }
    if (model.busy || exportBusy || settingsTransferBusy) {
      notify(settingsTransferBusy ? t('Finishing settings transfer…') : exportBusy ? t('Finishing export…') : t('Finishing project changes…'));
      return;
    }
    const vault = model.vault;
    const hasCloseHook = vault && activeCommunity.some((plugin) => plugin.manifest.events?.includes('project-close'));
    const needsSave = [...model.documents.values()].some((document) => document.dirty || document.saving);
    model.busy = model.managingFiles = true;
    try {
      if (restartForUpdate && !(await invoke<AppUpdateStatus>('app_update', { action: 'status' })).canRestart) {
        appUpdateError = t('Close the other Lode windows before restarting to update.');
        return;
      }
      if ((needsSave || hasCloseHook) && !await model.prepareToLeave()) return;
      await projectSettingsSession?.pending;
      if (allowTray && await invoke<boolean>('hide_to_tray').catch(() => false)) return;
      if (looseFileViewer && !await looseFileViewer.canCloseWindow()) return;
      if (vault && (needsSave || hasCloseHook)) await model.onPluginProjectClose?.(vault);
      const finishClosing = async () => {
        if (!appUpdaterAvailable || (!restartForUpdate && (!autoInstallAppUpdates || autoInstallFailed))) {
          await getCurrentWindow().destroy();
          return;
        }
        try {
          await invoke<AppUpdateStatus>('app_update', { action: restartForUpdate ? 'installAndRestart' : 'install' });
        } catch (error) {
          appUpdateError = message(error);
          if (!restartForUpdate) {
            autoInstallFailed = true;
            uiError = t('{error} You can quit again or retry in Settings → General.', { error: appUpdateError });
          }
          return;
        }
        if (!restartForUpdate) await getCurrentWindow().destroy();
      };
      if (appUpdaterAvailable && autoInstallAppUpdates && navigator.locks) {
        await navigator.locks.request('lode.app-update-close', finishClosing);
      } else {
        await finishClosing();
      }
    } catch (error) { uiError = message(error); }
    finally { model.busy = model.managingFiles = false; }
  }

  onMount(() => {
    void styleManager.load();
    if (windowsDesktop) void updateGraphics();
    const transferToken = projectToken ?? detachedToken;
    let startup = transferToken ? openTransferredWorkspace(transferToken, !!projectToken) : Promise.resolve();
    let disposed = false;
    if (showSync) {
      void invoke<boolean>('lode_sync_beta_available').then((available) => {
        if (!disposed) syncBeta = available === true;
      }).catch(() => { if (!disposed) syncBeta = false; });
    }
    let unlisten: (() => void) | undefined;
    let unlistenCapture: (() => void) | undefined;
    let unlistenTrayQuit: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;
    const visualViewport = mobileApp ? window.visualViewport : undefined;
    const updateMobileViewport = () => {
      if (visualViewport?.scale === 1) document.documentElement.style.setProperty('--mobile-height', `${Math.floor(visualViewport.height)}px`);
    };
    updateMobileViewport();
    visualViewport?.addEventListener('resize', updateMobileViewport);
    const firstLaunch = !recentVaults.length;
    const hasCaptureAtStartup = () => captureRequests.length || mobileApp && mobileCaptureDrafts.some(({ finished }) => !finished);
    const offerTour = () => {
      if (transferToken || newWorkspace || disposed || hasCaptureAtStartup() || !firstLaunch) return;
      try { if (localStorage.getItem(guidedTourKey) || hasSavedSampleNotes()) return; }
      catch { /* The tour can still be dismissed for this session. */ }
      openGuidedTour();
    };
    const openStartupProject = async () => {
      if (transferToken || disposed || (!mobileApp && captureRequests.length) || currentModal || model.busy || model.vault) return;
      const latest = recentVaults[0];
      if (!latest || latest === sampleProjectRoot) {
        if (!hasCaptureAtStartup() || !firstLaunch) await openSampleProject();
      } else if (mobileApp) {
        if (latest.startsWith('lode-sync:')) {
          const projects = await listMobileSyncProjects().catch(() => []);
          const project = projects.find(({ id }) => MobileSyncVault.rootFor(id) === latest);
          if (project && !disposed && !currentModal && !model.vault) await openMobileSyncWorkspace(project);
          return;
        }
        const last = new DesktopVault(latest).name;
        const names: string[] = await listMobileProjects().catch(() => []);
        if (!disposed && !currentModal && !model.vault && names.includes(last)) await manageMobileProject('open', last);
      } else {
        const vault = await model.selectProjectFolder(latest, { rememberedOnly: true });
        if (vault && !disposed && !currentModal && !model.vault && !model.busy && !captureRequests.length) {
          await switchVault(undefined, undefined, vault);
        }
      }
      offerTour();
    };
    const outsideEdits = setInterval(() => { if (!document.hidden && !model.vault?.synced) void checkEditorFile(); }, 2500);
    const scheduledBackups = setInterval(() => { if (!document.hidden) void model.runScheduledBackups(); }, 60_000);
    const accountDefaultsRefresh = showSync ? setInterval(() => {
      if (document.hasFocus()) refreshWritingDefaults();
    }, accountPreferencesInterval) : undefined;
    const appUpdates = desktopWindow ? setInterval(checkDailyAppUpdate, 60_000) : undefined;
    if (desktopWindow) {
      void invoke<AppUpdateStatus>('app_update', { action: 'status' }).then(({ supported }) => {
        if (!disposed) appUpdaterAvailable = supported;
      }).catch(() => {
        if (!disposed) appUpdaterAvailable = false;
      }).finally(() => { if (!disposed) checkDailyAppUpdate(); });
    }
    if (desktop) {
      void removeLegacyFastOcr().catch(() => {});
    }
    const checkPluginUpdates = () => { if (pluginsReady && !networkSettings.offline && !document.hidden && !detachedToken && !secondaryWorkspace) void community.checkUpdates(); };
    const pluginUpdates = setInterval(checkPluginUpdates, 60_000);
    // Give the workspace a rendering opportunity before starting optional plugin work.
    const afterPaint = () => new Promise<void>((resolve) => {
      const fallback = setTimeout(() => { cancelAnimationFrame(frame); resolve(); }, 150);
      const frame = requestAnimationFrame(() => {
        clearTimeout(fallback);
        setTimeout(resolve, 0);
      });
    });
    let unlistenPluginLinks: (() => void) | undefined;
    let unlistenPluginLaunches: (() => void) | undefined;
    let unlistenMcpCitations: (() => void) | undefined;
    let pluginLaunchStartup: Promise<void> | undefined;
    if (desktopWindow && !detachedToken) {
      void getCurrentWindow().listen<{ project: string; path: string; heading: string }>('mcp-open-citation', ({ payload }) => {
        if (disposed || mcpProject?.root !== payload.project || model.busy) return;
        if (!model.entries.some(({ path, kind }) => path === payload.path && (kind === 'note' || kind === 'attachment' && isPdf(path)))) return;
        void openFileAtFragment(payload.path, payload.heading).catch((error) => { if (!disposed) uiError = message(error); });
      }).then((stop) => {
        if (disposed) stop();
        else unlistenMcpCitations = stop;
      }).catch(() => undefined);
      const routeExternalPlugin = (request: PluginExternalRequest) => {
        if (!model.vault) notify(t('Open a project that has this plugin enabled to run the hook.'));
        void trustedPlugins.dispatchExternal(request);
      };
      const readPluginLaunches = async () => {
        const requests = await invoke<(Extract<PluginExternalRequest, { type: 'cli' }>
          | { type: 'protocol'; url: string } | { type: 'wake'; owner: string; project: string })[]>('take_plugin_launches');
        for (const request of requests) {
          if (disposed) return;
          if (request.type === 'cli') routeExternalPlugin(request);
          else if (request.type === 'protocol') {
            const external = pluginGlobalUrl(request.url);
            if (external) routeExternalPlugin(external);
          }
          else if (!model.vault && !model.busy && !currentModal && !secondaryWorkspace) {
            await afterPaint();
            if (disposed) return;
            await community.initialize();
            const plugin = community.plugins.find((entry) => entry.manifest.id === request.owner);
            if (plugin && community.hasPermission(plugin, request.project, 'jobs:os')
              && community.hasPermission(plugin, request.project, 'app:trusted') && !disposed && !model.vault && !model.busy && !currentModal) {
              await switchVault(undefined, undefined, request.project);
            }
          }
        }
      };
      const reportLaunchError = (error: unknown) => { if (!disposed) community.record('lode', 'warn', message(error)); };
      pluginLaunchStartup = getCurrentWindow().listen('plugin-launch-requested', () => { void readPluginLaunches().catch(reportLaunchError); }).then(async (stop) => {
        if (disposed) { stop(); return; }
        unlistenPluginLaunches = stop;
        if (!secondaryWorkspace) await readPluginLaunches();
      }).catch(reportLaunchError);
    }
    if (desktopWindow && !detachedToken && !secondaryWorkspace) {
      const route = (urls: string[] | null) => {
        if (!disposed) for (const url of urls ?? []) void trustedPlugins.dispatchProtocol(url, true);
      };
      void getCurrentWindow().listen<string[]>('deep-link://new-url', ({ payload }) => route(payload)).then((stop) => {
        if (disposed) { stop(); return; }
        unlistenPluginLinks = stop;
        return invoke<string[] | null>('plugin:deep-link|get_current').then(route);
      }).catch((error) => { community.record('lode', 'warn', message(error)); });
    }
    const checkCaptureRequest = async () => {
      try {
        const requests = await invoke<CaptureLaunch[]>('take_capture_request');
        if (!disposed && requests.length) {
          captureRequests = [...captureRequests, ...(mobileApp ? stageMobileCaptures(requests) : requests)];
        }
      } catch (error) { if (!disposed) uiError = message(error); }
    };
    let checkingSharedCaptures = false;
    const checkSharedCaptures = async () => {
      if (disposed || checkingSharedCaptures || document.hidden) return;
      checkingSharedCaptures = true;
      try {
        await clearFinishedShares();
        const shared = await invoke<SharedCapture[]>('shared_captures', {
          known: mobileCaptureDrafts.filter(({ files }) => files?.length).map(({ id }) => id),
        });
        if (disposed || !shared.length) return;
        const previous = mobileCaptureDrafts;
        const additions = shared.filter(({ id }) => !previous.some((draft) => draft.id === id))
          .map(({ id, text, files }) => ({ id, text, project: vaultKey, files: files?.map((name) => ({ name })) }));
        if (!persistMobileCaptures([...previous, ...additions])) {
          mobileCaptureDrafts = previous;
          return;
        }
        captureRequests = [...captureRequests, ...additions.map(({ id, text }) => ({ text, path: null, draftId: id }))];
        const received = shared.filter(({ files }) => !files?.length).map(({ id }) => id);
        if (received.length) await invoke('shared_captures', { received });
      } catch {
        if (!disposed) uiError = t('Could not open shared captures.');
      } finally { checkingSharedCaptures = false; }
    };
    const receivesSharedCaptures = mobileApp && !androidApp;
    if (receivesSharedCaptures) {
      document.addEventListener('visibilitychange', checkSharedCaptures);
      window.addEventListener('focus', checkSharedCaptures);
    }
    const captureReady = mobileApp || desktopWindow && !detachedToken
      ? (mobileApp
        ? listen('quick-capture-requested', checkCaptureRequest)
        : getCurrentWindow().listen('quick-capture-requested', checkCaptureRequest)).then(async (stop) => {
        if (disposed) stop();
        else unlistenCapture = stop;
        if (!disposed && !secondaryWorkspace) {
          await checkCaptureRequest();
          if (receivesSharedCaptures) await checkSharedCaptures();
        }
      }).catch((error) => { if (!disposed) uiError = message(error); })
      : undefined;
    if (desktopWindow) {
      if (!secondaryWorkspace && !detachedToken && captureReady) startup = captureReady.then(async () => {
        await pluginLaunchStartup;
        if (!await looseFileViewer?.openedAtStartup()) await openStartupProject();
      }).finally(() => { desktopStartupPending = false; });
      const desktopAppWindow = getCurrentWindow();
      if (windowsDesktop && !detachedToken) {
        void desktopAppWindow.listen<[number, string[], { x: number; y: number }]>('lode-files-dropped', ({ payload }) => {
          void openDesktopDrop(...payload).catch((error) => { if (!disposed) uiError = message(error); });
        }).then((stop) => {
          if (disposed) stop();
          else unlistenDrop = stop;
        }).catch((error) => { if (!disposed) uiError = message(error); });
      }
      void desktopAppWindow.listen('tray-quit-requested', () => { void closeDesktopWindow(false); }).then((stop) => {
        if (disposed) stop();
        else {
          unlistenTrayQuit = stop;
          trayReady = true;
        }
      }).catch((error) => { if (!disposed) uiError = message(error); });
      void desktopAppWindow.onCloseRequested(async (event) => {
        event.preventDefault();
        await closeDesktopWindow(closeToTray && trayReady);
      }).then(async (stop) => {
        if (disposed) stop();
        else {
          unlisten = stop;
          if (windowsDesktop) {
            try {
              await desktopAppWindow.setDecorations(false);
              if (!disposed) customWindowFrame = true;
            } catch { /* Keep the native frame if custom window controls are unavailable. */ }
          }
        }
      }).catch((error) => { uiError = message(error); });
    } else if (mobileApp) {
      startup = Promise.resolve(captureReady).then(openStartupProject).finally(() => { mobileStartupPending = false; });
    }
    else offerTour();
    if (desktopWindow || mobileApp) {
      void startup.catch((error) => { if (!disposed) uiError = message(error); }).then(afterPaint).then(async () => {
        if (disposed) return;
        pluginsReady = true;
        await community.initialize();
        if (!disposed) checkPluginUpdates();
      }).catch(() => { /* The Plugins dialog can retry and show the error. */ });
    }
    return () => {
      styleManager.destroy();
      searchClient.destroy();
      community.stopWatching();
      trustedPlugins.stop();
      unlistenPluginLinks?.();
      unlistenPluginLaunches?.();
      unlistenMcpCitations?.();
      disposed = true;
      void captureWindowListener?.then((stop) => stop()).catch(() => undefined);
      unlisten?.();
      unlistenCapture?.();
      document.removeEventListener('visibilitychange', checkSharedCaptures);
      window.removeEventListener('focus', checkSharedCaptures);
      unlistenTrayQuit?.();
      unlistenDrop?.();
      visualViewport?.removeEventListener('resize', updateMobileViewport);
      if (visualViewport) document.documentElement.style.removeProperty('--mobile-height');
      clearInterval(outsideEdits);
      clearInterval(scheduledBackups);
      clearInterval(accountDefaultsRefresh);
      clearInterval(appUpdates);
      clearInterval(pluginUpdates);
      clearTimeout(feedbackTimer);
      attachmentJob?.abort();
    };
  });

  $effect(() => {
    if ((!shortcutProject && !captureRequests.length) || mobileStartupPending || currentModal || guidedTourOpen ||
        model.busy || model.managingFiles || mobileProjectBusy || mobileSyncEditing || recordingPhase ||
        exportBusy || settingsTransferBusy || presentation || journalRunning || workspaceDeleteDialog?.open) return;
    untrack(() => {
      const resume = shortcutProject;
      shortcutProject = undefined;
      if (resume === 'capture') {
        if (mobileCapture) {
          loadMobileCaptureDefault(vaultKey);
          updateMobileCapture({ ...mobileCapture, project: vaultKey });
          void showModal('capture');
        }
      } else if (resume === 'today') {
        if (model.vault) void runJournalNote('daily');
      } else {
        const request = captureRequests.shift();
        if (request?.direct && model.vault && captureShortcut?.project === vaultKey &&
            captureShortcut.token === request.direct && request.text?.trim()) {
          void saveDirectCapture(request);
        } else if (!request?.today) void openCapture(request);
        else if (model.vault) void runJournalNote('daily');
        else {
          shortcutProject = 'today';
          void openFolder();
        }
      }
    });
  });

  $effect(() => {
    const vault = model.vault;
    untrack(() => {
      if (activeProjectSettings) applyProjectSettings();
      projectSettingsSession = vault && desktop ? { vault, read: 0, failed: false } : undefined;
      library = undefined;
      projectSettings = undefined;
      useProfileSettings = Boolean(vault && loadEnabledPreference(`lode.project-profile-settings.v1:${vault.root}`));
      projectSettingsReady = false;
      projectSettingsWriting = false;
      projectSettingsReadError = '';
      projectSettingsSaveError = '';
      if (projectSettingsSession) void readProjectSettings(projectSettingsSession.vault);
    });
    if (!vault || vault.synced) return;
    return watchProject(vault.root, desktopWindow, (paths, reconcile, signal) => {
      if (vault === model.vault) refreshGitChanges?.();
      if (reconcile || paths.has(projectSettingsPath)) void readProjectSettings(vault);
      if (!paths.has(projectSettingsPath)) return checkVaultTree(paths, reconcile, signal);
      const notes = new Set(paths);
      notes.delete(projectSettingsPath);
      return reconcile || notes.size ? checkVaultTree(notes, reconcile, signal) : Promise.resolve(true);
    });
  });

  async function checkEditorFile(force = false, paths?: ReadonlySet<string>) {
    const documents = [...model.documents.values()].filter((document) => !paths || paths.has(document.active))
      .map((document) => ({ document, revision: document.documentRevision }));
    const focused = document.activeElement?.matches('.cm-content');
    await Promise.all(documents.map(({ document }) => document.checkOutsideEdit(force)));
    const changed = documents.filter(({ document, revision }) => document.documentRevision !== revision);
    if (!changed.length) return;
    for (const { document } of changed) {
      panes.forEach(({ active }, index) => { if (active === document.active) paneUI[index].reset(); });
    }
    notify(t('Note updated from disk'));
    if (focused && !currentModal && changed.some(({ document }) => document === note)) { await tick(); activeEditor?.focus(); }
  }

  function notify(text: string) {
    captureSavedNote = undefined;
    feedback = text;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { feedback = ''; captureSavedNote = undefined; }, 2600);
  }

  function checkDailyAppUpdate() {
    const enabled = () => autoCheckAppUpdates || (appUpdaterAvailable && autoInstallAppUpdates);
    if (!desktopWindow || appUpdaterAvailable === undefined || networkSettings.offline || !enabled()) return;
    if (!navigator.locks) {
      void checkForAppUpdates('scheduled');
      return;
    }
    void navigator.locks.request(lastAppUpdateCheckKey, { ifAvailable: true }, (lock) => {
      if (lock && enabled()) return checkForAppUpdates('scheduled');
    }).catch(() => {
      if (enabled()) void checkForAppUpdates('scheduled');
    });
  }

  async function checkForAppUpdates(source: AppUpdateCheckSource = 'manual') {
    if (networkSettings.offline || appUpdateCheck || downloadingAppUpdate) return;
    const now = Date.now();
    try { lastAppUpdateCheck = Math.max(lastAppUpdateCheck, Number(localStorage.getItem(lastAppUpdateCheckKey)) || 0); }
    catch { /* Keep the last check time for this session. */ }
    if (source === 'scheduled' && now >= lastAppUpdateCheck && now - lastAppUpdateCheck < appUpdateCheckInterval) return;
    lastAppUpdateCheck = now;
    try { localStorage.setItem(lastAppUpdateCheckKey, String(now)); }
    catch { /* Keep the last check time for this session. */ }
    appUpdateCheck = source;
    if (source === 'manual') appUpdateError = '';
    try {
      const result: AppUpdateResult = appUpdaterAvailable
        ? await invoke<AppUpdateStatus>('app_update', { action: 'check' })
        : { tag: await invoke<string | null>('check_app_update') };
      if (source === 'manual' || result.tag) {
        appUpdateResult = result;
        appUpdateError = '';
      } else if (appUpdateResult?.tag) {
        appUpdateResult = undefined;
        appUpdateError = '';
      }
      if (result.tag && !result.manual && appUpdaterAvailable && autoInstallAppUpdates) {
        if (!result.downloaded) {
          appUpdateCheck = undefined;
          await downloadAppUpdate(false);
        }
      } else if (source === 'scheduled' && result.tag && autoCheckAppUpdates && (!appUpdaterAvailable || !autoInstallAppUpdates)) {
        notify(t('Lode {version} is available. See Settings → General.', { version: result.tag }));
      }
    } catch (error) {
      if (source === 'manual') appUpdateError = message(error);
    } finally {
      appUpdateCheck = undefined;
    }
  }

  async function downloadAppUpdate(restart: boolean) {
    if (downloadingAppUpdate) return;
    downloadingAppUpdate = true;
    appUpdateError = '';
    try {
      appUpdateResult = await invoke<AppUpdateStatus>('app_update', { action: restart ? 'download' : 'downloadAutomatically' });
      if (appUpdateResult.downloaded) {
        autoInstallFailed = false;
        if (restart) await closeDesktopWindow(false, true);
      }
    } catch (error) {
      appUpdateError = message(error);
    } finally {
      downloadingAppUpdate = false;
    }
  }

  async function openAppRelease(url: string) {
    try { await openUrl(url); }
    catch (error) { uiError = message(error); }
  }

  let officialSettingsBrowser = $state<CommunityPluginsPanel>();
  let communitySettingsBrowser = $state<CommunityPluginsPanel>();

  async function viewPluginLogs(id: string, trigger: HTMLButtonElement) {
    const official = !!community.plugins.find(({ manifest }) => manifest.id === id)?.official;
    const page = official ? 'plugins' : 'community-plugins';
    await showModal(page, trigger);
    if (currentModal === page) (official ? officialSettingsBrowser : communitySettingsBrowser)?.revealPluginLogs();
  }

  async function disableSlowPlugin(id: string, project: string | null) {
    const plugin = community.plugins.find(({ manifest }) => manifest.id === id);
    if (!plugin || !project || vaultKey !== project) return;
    try {
      await community.grant(plugin, project, false);
      community.dismissPerformanceAlert(id);
    } catch (error) { uiError = message(error); }
  }

  const pluginSearchEntries = $derived.by(() => {
    const entries: SettingsSearchResult[] = bundledPluginList.map(({ id, name, description }) => ({
      page: 'plugins', label: localizePluginLabel(name, true), description: localizePluginLabel(description, true),
      plugin: { id: `bundled:${id}` },
    }));
    if (!desktopWindow && !mobileApp) return entries;
    for (const plugin of community.plugins) {
      const { id, name, settings, settingsPages, panels } = plugin.manifest;
      const official = !!plugin.official;
      const page = official ? 'plugins' : 'community-plugins';
      const group = localizePluginLabel(name, official);
      entries.push({ page, label: group, plugin: { id } });
      for (const field of settings ?? []) {
        entries.push({ page, label: field.label, description: field.description, group, plugin: { id, field: field.id } });
      }
      if (model.vault && community.canRun(plugin, vaultKey)) {
        for (const panel of panels ?? []) {
          if (settingsPages?.includes(panel.id)) {
            entries.push({ page, label: localizePluginLabel(panel.title, official), group, plugin: { id, panel: panel.id } });
          }
        }
      }
      for (const panel of trustedPlugins.settingsPages) {
        if (panel.owner === id) {
          entries.push({ page, label: localizePluginLabel(panel.title, official), group, plugin: { id, trustedPanel: panel.id } });
        }
      }
    }
    return entries;
  });

  const settingsSearchEntries = $derived<SettingsSearchResult[]>([
    ...builtInSettingsSearch({
      desktop: desktopWindow, windows: windowsDesktop, updater: appUpdaterAvailable ?? false,
      project: !!model.vault, vim: keyboard.vim, frontmatter: model.newNoteFrontmatter.enabled,
      customLists: orderedLists.mode === 'custom', split: view === 'split',
    }),
    ...pluginSearchEntries,
  ]);

  async function openSettingsResult(result: SettingsSearchResult) {
    if (result.appearance) appearanceSection = result.appearance;
    if (currentModal !== result.page) await showModal(result.page);
    else await tick();
    if (currentModal !== result.page) return;
    if (result.plugin) {
      const browser = result.page === 'plugins' ? officialSettingsBrowser : communitySettingsBrowser;
      await browser?.revealPluginSetting(result.plugin);
      return;
    }
    const target = result.target && dialog.querySelector<HTMLElement>(
      `#${CSS.escape(result.target)}, [data-setting-target="${CSS.escape(result.target)}"]`,
    );
    if (target) revealSetting(target);
    else dialog.querySelector<HTMLElement>('#modal-title')?.focus();
  }

  function settingsLocation(trigger = document.activeElement): SettingsLocation | undefined {
    if (!isSettingsPage(currentModal)) return;
    return { page: currentModal, triggerId: trigger?.id, scrollTop: dialog.querySelector('.settings-scroll')?.scrollTop ?? 0 };
  }

  async function showModal(kind: Modal | 'plugin-suggestion', trigger?: HTMLButtonElement, historyPath?: string, captureFromTap = false) {
    if (workspaceDeleteDialog?.open || mobileProjectBusy || mobileSyncEditing || resolvingConflict || settingsTransferBusy || model.managingFiles) return;
    syncHistoryPath = historyPath;
    closeLookup(false);
    defaultTemplateRequest = undefined;
    if (kind !== 'add-yaml') yamlTarget = undefined;
    if (kind !== 'set-note-cover') coverTarget = undefined;
    if (kind !== 'plugin-suggestion') pluginSuggestion?.finish(null);
    pluginModal?.finish();
    if (kind !== 'terminal') terminalTarget = undefined;
    if (kind !== 'community-panel') communityPanel = undefined;
    if (kind !== 'note-feed') noteFeed = undefined;
    if (kind !== 'format-markdown') formatTarget = undefined;
    if (kind !== 'find-replace') findReplaceTarget = undefined;
    if (kind !== 'insert-footnote' && kind !== 'insert-project-link' && kind !== 'insert-attachment' && kind !== 'insert-emoji' && kind !== 'insert-block-query') insertionTarget = undefined;
    if (currentModal === 'paste' && kind !== 'paste') resetPasteJob();
    if (kind !== 'insert-template') templateTarget = undefined;
    if (kind !== 'named-template') namedTemplate = undefined;
    if (kind !== 'note-from-template') ruleTemplate = undefined;
    if (kind !== 'note-from-template') templateNoteSource = undefined;
    creatingTemplateFromPicker = false;
    if (kind === 'new-template') templateDraft = '# {{title}}\n\n';
    if (kind !== 'selection-template') selectionTemplate = undefined;
    if (kind !== 'extract-note') extraction = undefined;
    if (kind !== 'merge-notes') mergePreview = undefined;
    if (kind !== 'transfer-note-selection') selectionTransfer = undefined;
    if (kind !== 'append-note') appendTarget = undefined;
    if (kind !== 'daily-template') finishJournalTemplate();
    menuRequest = undefined;
    settingsReturn = kind !== 'palette' && !isSettingsPage(kind) ? settingsLocation(trigger) : undefined;
    currentModal = kind;
    modalError = '';
    settingsTransferStatus = '';
    newTitle = kind === 'name-command' ? commandNameDraft?.title ?? ''
      : kind === 'project-link-alias' && vaultKey ? loadProjectLinkAliases().get(vaultKey) ?? '' : '';
    if (mobileApp && (kind === 'recent-vaults' || kind === 'palette')) {
      if (kind === 'recent-vaults') {
        mobileProjectName = '';
        mobileZipPreview = undefined;
        mobileProjectStatus = '';
        mobileDeviceExport = undefined;
        mobileSyncedProjects = [];
      }
      void listMobileProjects().then((names) => { mobileProjects = names; }).catch((error) => {
        if (currentModal === kind) modalError = message(error);
      });
    }
    if (kind === 'paste') {
      void loadPaste().catch((error) => { modalError = message(error); });
    }
    if (mobileApp && kind === 'capture') {
      // WKWebView can show the keyboard when focus is still part of the tap.
      if (captureFromTap) flushSync();
      else await tick();
      if (!dialog.open) dialog.showModal();
      dialog.querySelector<HTMLElement>(mobileCapture?.text ? '#modal-title' : '#capture-text')?.focus();
      return;
    }
    await tick();
    if (kind === 'plugin-suggestion' && currentModal !== kind) return;
    if (!dialog.open) dialog.showModal();
    if (kind === 'palette') dialog.querySelector<HTMLInputElement>('[data-palette-input]')?.focus();
    else if (kind === 'recent-vaults' && !mobileApp) projectPicker?.focus();
    else if (kind === 'command-buttons') dialog.querySelector<HTMLInputElement>('[data-command-button-search]')?.focus();
    else if (kind === 'plugin-suggestion') dialog.querySelector<HTMLInputElement>('[data-plugin-suggestion-search]')?.focus();
    else if (kind === 'insert-project-link' || kind === 'insert-attachment' || kind === 'set-note-cover') dialog.querySelector<HTMLInputElement>('[data-link-picker-focus]')?.focus();
    else if (kind === 'insert-emoji') dialog.querySelector<HTMLInputElement>('[data-emoji-picker-focus]')?.focus();
    else if (kind === 'find-replace') dialog.querySelector<HTMLInputElement>('[data-find-replace-query]')?.select();
    else if (kind === 'keyboard') dialog.querySelector<HTMLInputElement>('[data-shortcut-search]')?.focus();
    else if (kind === 'project-icon') dialog.querySelector<HTMLInputElement>('[data-project-icon-focus]')?.focus();
    else if (isSettingsPage(kind)) dialog.querySelector<HTMLElement>('#modal-title')?.focus();
    else if (kind === 'journal-calendar') dialog.querySelector<HTMLInputElement>('[data-journal-focus]')?.focus();
    else if (kind === 'append-note') appendField?.focus();
    else if (kind === 'import-pdf') dialog.querySelector<HTMLButtonElement>('[data-pdf-focus]')?.focus();
    else if (kind === 'insert-template' || kind === 'named-template' || kind === 'note-from-template' || kind === 'daily-template') dialog.querySelector<HTMLElement>('[data-template-focus]')?.focus();
    else if (kind === 'transfer-note-selection') dialog.querySelector<HTMLElement>('[data-selection-transfer-focus]')?.focus();
    else if (kind === 'properties') dialog.querySelector<HTMLInputElement>('[data-property-name]')?.focus();
    else if (kind === 'add-yaml') dialog.querySelector<HTMLElement>('input:not([readonly]), textarea:not([readonly])')?.focus();
    else if (kind === 'move' || kind === 'merge-notes') dialog.querySelector('select')?.focus();
    else {
      (field ?? dialog.querySelector<HTMLButtonElement>('[data-settings-back]'))?.focus();
      if (kind === 'rename' || kind === 'rename-folder' || kind === 'rename-attachment' || kind === 'duplicate' || kind === 'name-command') field?.select();
    }
  }

  function openPalette(scope: PaletteScope = 'all', query = '') {
    resumePalette = undefined;
    if (scope !== 'note-results') paletteNoteResults = undefined;
    paletteSelectionQuery = activeSearchSelection();
    palettePluginSelection = pluginSelection(focusedPane);
    paletteScope = scope;
    paletteQuery = query;
    return showModal('palette');
  }

  function openFilePicker(index = focusedPane) {
    focusedPane = index;
    return openPalette('new-tab');
  }

  function openGuidedTour(trigger?: HTMLButtonElement) {
    if (guidedTourOpen || presentation || model.managingFiles || settingsTransferBusy) return;
    const origin = trigger ? settingsLocation(trigger) : undefined;
    if (currentModal && !origin) return;
    if (origin) closeModal();
    guidedTourReturn = origin;
    menuRequest = undefined;
    guidedTourOpen = true;
  }

  function closeGuidedTour(openSync = false) {
    const origin = guidedTourReturn;
    guidedTourReturn = undefined;
    guidedTourOpen = false;
    try { localStorage.setItem(guidedTourKey, 'seen'); }
    catch { /* The tour is dismissed for this session. */ }
    if (openSync) void showModal('lode-sync');
    else if (origin) void restoreSettingsLocation(origin);
    else if (document.activeElement === document.body) paletteButton?.focus({ preventScroll: true });
  }

  function openAppearance(section: AppearanceSection = 'themes') {
    appearanceSection = section;
    return showModal('appearance');
  }

  async function restoreSettingsLocation(location: SettingsLocation) {
    await showModal(location.page);
    if (currentModal !== location.page || !dialog.open) return;
    const scroll = dialog.querySelector('.settings-scroll');
    if (scroll) scroll.scrollTop = location.scrollTop;
    if (location.triggerId) document.getElementById(location.triggerId)?.focus({ preventScroll: true });
  }

  function backToSettings() {
    if (settingsReturn) return restoreSettingsLocation(settingsReturn);
  }

  function closeModal() {
    if (mobileProjectBusy || mobileSyncEditing || resolvingConflict || mobileCaptureSaving && currentModal === 'capture') return;
    if (currentModal === 'recent-vaults' && mobileZipPreview) dismissMobileZipPreview();
    if (currentModal === 'paste') resetPasteJob();
    if (resumePalette) {
      const { scope, query } = resumePalette;
      void openPalette(scope, query);
      return;
    }
    pluginSuggestion?.finish(null);
    pluginModal?.finish();
    menuRequest = undefined;
    dialog.close();
    currentModal = null;
    noteFeed = undefined;
    settingsReturn = undefined;
    paletteNoteResults = undefined;
    terminalTarget = undefined;
    communityPanel = undefined;
    formatTarget = undefined;
    findReplaceTarget = undefined;
    insertionTarget = undefined;
    templateTarget = undefined;
    defaultTemplateRequest = undefined;
    templateNoteSource = undefined;
    ruleTemplate = undefined;
    yamlTarget = undefined;
    coverTarget = undefined;
    namedTemplate = undefined;
    selectionTemplate = undefined;
    extraction = undefined;
    mergePreview = undefined;
    selectionTransfer = undefined;
    appendTarget = undefined;
    finishJournalTemplate();
  }

  function suggestForPlugin(options: PluginSuggestionOptions, active: () => boolean, dispose: (fn: PluginCleanup) => PluginCleanup) {
    if (!active() || currentModal || guidedTourOpen || presentation || model.busy) return Promise.resolve(null);
    if (!options.title.trim() || new Set(options.items.map(({ id }) => id)).size !== options.items.length
      || options.items.some(({ id, label }) => !id.trim() || !label.trim())) {
      throw new Error(t('Give the dialog a title and each suggestion a unique ID and label.'));
    }
    return new Promise<string | null>((resolve) => {
      let unregister = () => {};
      const request = {
        options: structuredClone(options),
        finish: (id: string | null) => {
          if (pluginSuggestion !== request) return;
          pluginSuggestion = undefined;
          unregister();
          resolve(id);
        },
      };
      pluginSuggestion = request;
      unregister = dispose(() => {
        if (pluginSuggestion !== request) return;
        request.finish(null);
        if (currentModal === 'plugin-suggestion') closeModal();
      });
      void showModal('plugin-suggestion').then(() => {
        if (currentModal !== 'plugin-suggestion') request.finish(null);
      }).catch(() => {
        if (pluginSuggestion === request && currentModal === 'plugin-suggestion') closeModal();
        else request.finish(null);
      });
    });
  }

  function choosePluginSuggestion(id: string) {
    pluginSuggestion?.finish(id);
    closeModal();
  }

  function openTrustedModal(options: PluginCustomModal & { wide?: boolean }, active: () => boolean, dispose?: (fn: PluginCleanup) => PluginCleanup) {
    if (!active() || pluginModal || (currentModal && !isSettingsPage(currentModal))
      || guidedTourOpen || presentation || model.busy || settingsTransferBusy) return Promise.resolve(undefined);
    if (!options.title.trim() || typeof options.mount !== 'function') throw new Error(t('Give the dialog a title and a mount callback.'));
    return new Promise<PluginJson | undefined>((resolve) => {
      let unregister = () => {};
      const request = {
        title: options.title, wide: options.wide, active,
        finish: (result?: PluginJson) => {
          if (pluginModal !== request) return;
          pluginModal = undefined;
          pluginDialog?.close();
          unregister();
          resolve(result);
        },
        mount: ((root, { signal }) => options.mount(root, { signal, close: (result) => {
          if (pluginModal !== request || signal.aborted) return;
          request.finish(structuredClone(result));
        } })) satisfies PluginMount,
      };
      pluginModal = request;
      if (dispose) unregister = dispose(() => request.finish());
      void tick().then(() => {
        if (pluginModal !== request) return;
        if (!pluginDialog) { request.finish(); return; }
        pluginDialog.showModal();
        pluginDialog.querySelector<HTMLElement>('[autofocus]')?.focus();
      }).catch(() => request.finish());
    });
  }

  function currentExportSource(): ExportSource | undefined {
    if (!note || exportBusy || settingsTransferBusy || model.managingFiles) return;
    return { title: activeTitle, path: activePath, markdown: note.draft, vault: model.vault, resolver: model.resolver, readNote: readPreviewNote,
      trustedMarkdown, pluginSyntax, pluginSerializers, listPattern };
  }

  function openExport() {
    const source = currentExportSource();
    if (!source) return;
    exportSource = source;
    exportGroup = undefined;
    exportLayout = 'note';
    printSettings = { ...defaultPrintSettings };
    exportStatus = '';
    return showModal('export');
  }

  async function openGroupExport(paths: readonly string[], name = t('Selected notes')) {
    if (exportBusy || settingsTransferBusy || model.managingFiles || !model.vault) return;
    const vault = model.vault;
    const resolver = model.resolver;
    const readNote = readPreviewNote;
    const sources: ExportSource[] = [];
    exportBusy = true;
    try {
      for (const path of [...new Set(paths)].sort()) {
        const markdown = await readNote(path);
        if (markdown === undefined) throw new Error(t("Could not read {path}.", { path }));
        sources.push({ title: noteTitle(path), path, markdown, vault, resolver, readNote, trustedMarkdown, pluginSyntax, pluginSerializers, listPattern });
      }
      if (model.vault !== vault || !sources.length) return;
      exportSource = sources[0];
      exportGroup = { name, sources };
      exportSeparately = false;
      exportLayout = 'note';
      printSettings = { ...defaultPrintSettings };
      exportStatus = '';
      await showModal('export');
    } catch (error) { uiError = message(error); }
    finally { exportBusy = false; }
  }

  async function toggleFullscreen() {
    if (distractionFree) return leaveDistractionFree();
    if (fullscreenPending) return;
    if (!desktop && !document.fullscreenEnabled) {
      notify(t('Fullscreen is unavailable in this browser.'));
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
    presentation = { title: activeTitle, path: activePath, markdown: note.draft, vault: model.vault, resolver: model.resolver, readNote: readPreviewNote,
      listPattern, pluginSyntax, pluginSerializers };
  }

  function releasePrintSurface() {
    printable?.dispose();
    printable = undefined;
    printStyle = '';
    if (previousPrintTitle !== undefined) document.title = previousPrintTitle;
    previousPrintTitle = undefined;
    restorePrintDialog?.();
    restorePrintDialog = undefined;
  }

  function dialogClosed() {
    if (dialog.open) return;
    if (resumePalette) { closeModal(); return; }
    if (currentModal === 'paste') resetPasteJob();
    pluginSuggestion?.finish(null);
    menuRequest = undefined;
    currentModal = null;
    noteFeed = undefined;
    settingsReturn = undefined;
    paletteNoteResults = undefined;
    terminalTarget = undefined;
    communityPanel = undefined;
    formatTarget = undefined;
    findReplaceTarget = undefined;
    insertionTarget = undefined;
    templateTarget = undefined;
    defaultTemplateRequest = undefined;
    templateNoteSource = undefined;
    ruleTemplate = undefined;
    yamlTarget = undefined;
    extraction = undefined;
    mergePreview = undefined;
    selectionTransfer = undefined;
    finishJournalTemplate();
    exportSource = undefined;
    exportGroup = undefined;
    if (!exportBusy) releasePrintSurface();
  }

  type ExportAction = 'print' | 'pdf' | 'html';

  function exportCurrentNote(action: ExportAction) {
    const source = currentExportSource();
    if (source) return exportDocument(action, source);
  }

  async function exportDocument(action: ExportAction, directSource?: ExportSource) {
    const source = directSource ?? exportSource;
    if (!source || exportBusy) return;
    const group = directSource ? undefined : exportGroup;
    const settings = directSource ? undefined : { ...printSettings };
    const layout = directSource ? 'note' : exportLayout;
    if (settings && layout === 'note' && (action === 'print' || action === 'pdf') && printSettingsError(settings)) return;
    const focused = document.activeElement;
    exportBusy = true;
    modalError = '';
    exportStatus = '';
    releasePrintSurface();
    const report = (status: string) => {
      if (directSource) notify(status);
      else exportStatus = status;
    };
    let saved = 0;
    try {
      const { preparePrintExport, saveStandaloneHtml, standaloneHtml, exportFileName, printDocumentTitle, pickPdfFolder } = await import('./lib/document-export');
      if (action === 'html') {
        const result = await saveStandaloneHtml(source, layout, desktop);
        if (result) report(typeof result === 'string' ? result : t('HTML exported'));
        return;
      }
      if (mobileApp) {
        await printMobileDocument(exportFileName(group?.name ?? source.title), await standaloneHtml(source, layout, group), layout === 'slides');
        return;
      }
      const nativePdf = action === 'pdf' && windowsDesktop;
      const batch = nativePdf && group && exportSeparately;
      const folder = batch ? await pickPdfFolder() : undefined;
      if (batch && !folder) return;
      const jobs = batch ? group.sources.map((note) => [note]) : [group?.sources ?? [source]];
      savingPrintPdf = nativePdf;
      for (const sources of jobs) {
        if (batch) exportStatus = t("Saving PDF {current} of {total}…", { current: saved + 1, total: jobs.length });
        releasePrintSurface();
        const title = !batch && group ? group.name : printDocumentTitle(sources[0]);
        previousPrintTitle = document.title;
        document.title = title;
        if (settings && layout === 'note') printStyle = printPageStyle(settings);
        printable = await preparePrintExport(sources, layout, false);
        await tick();
        await Promise.all([...printSurface?.querySelectorAll('img') ?? []].map((image) => image.decode().catch(() => undefined)));
        // A modal dialog makes the print surface inert, which removes its headings from the tagged PDF.
        if (currentModal === 'export' && dialog.matches(':modal')) {
          const scrollTop = dialog.scrollTop;
          dialog.close();
          dialog.show();
          dialog.scrollTop = scrollTop;
          restorePrintDialog = () => {
            if (currentModal !== 'export' || !dialog.open) return;
            const scrollTop = dialog.scrollTop;
            dialog.close();
            dialog.showModal();
            dialog.scrollTop = scrollTop;
            void tick().then(() => {
              if (!exportBusy && dialog.matches(':modal') && focused instanceof HTMLElement && dialog.contains(focused)) {
                focused.focus({ preventScroll: true });
              }
            });
          };
        }
        if (!nativePdf) { window.print(); break; }
        if (await invoke<boolean>('save_print_pdf', {
          name: exportFileName(batch ? sources[0].title : group?.name ?? source.title), slides: layout === 'slides',
          options: settings && layout === 'note' ? { folder, outline: settings.outline, backgrounds: settings.backgrounds } : undefined,
        })) saved++;
      }
      if (saved) report(!batch ? t('PDF saved') : saved === 1 ? t('1 PDF saved') : t('{count} PDFs saved', { count: saved }));
    } catch (error) {
      releasePrintSurface();
      exportStatus = '';
      if (directSource) uiError = message(error);
      else modalError = saved ? t('{saved} of {total} PDFs saved. {reason}', { saved, total: group?.sources.length ?? 1, reason: message(error) }) : message(error);
    } finally {
      if (savingPrintPdf) releasePrintSurface();
      savingPrintPdf = false;
      exportBusy = false;
    }
  }

  function openContextMenu(event: MouseEvent, groups: ContextMenuItem[][], { origin = event.currentTarget as HTMLElement, restoreFocus, caret, surface, row, label }: {
    origin?: HTMLElement;
    restoreFocus?: () => void;
    caret?: Pick<DOMRect, 'left' | 'bottom'> | null;
    surface?: MenuSurface;
    row?: string;
    label?: string;
  } = {}) {
    event.preventDefault();
    event.stopPropagation();
    const focused = document.activeElement;
    const anchor = focused instanceof HTMLElement && origin.contains(focused) ? focused : origin;
    const bounds = caret ?? anchor.getBoundingClientRect();
    const pointer = pointerContext(event);
    menuRequest = {
      x: pointer ? event.clientX : bounds.left + 4,
      y: pointer ? event.clientY : bounds.bottom,
      groups: groups.filter((group) => group.length),
      restoreFocus: restoreFocus ?? (() => anchor.focus({ preventScroll: true })),
      surface, row, label,
    };
  }

  function panelButtonVisible(id: BuiltInPanelButton) {
    return !layout.panelButtons.hidden.includes(id);
  }

  function togglePanelButton(id: BuiltInPanelButton) {
    const { hidden } = layout.panelButtons;
    applyLayout({ ...layout, panelButtons: { ...layout.panelButtons,
      hidden: hidden.includes(id) ? hidden.filter((button) => button !== id) : [...hidden, id],
    } });
  }

  function openCommandButtons(location: PanelButtonLocation = 'header') {
    commandButtonLocation = location;
    return showModal('command-buttons');
  }

  function saveCommandButton(button: CommandButton) {
    const { custom } = layout.panelButtons;
    updateCommandButtons(custom.some(({ id }) => id === button.id)
      ? custom.map((entry) => entry.id === button.id ? button : entry) : [...custom, button]);
  }

  function updateCommandButtons(custom: CommandButton[]) {
    applyLayout({ ...layout, panelButtons: { ...layout.panelButtons, custom } });
  }

  function panelButtonItems(panel: PanelButtonLocation | 'formatting'): ContextAction[] {
    const builtIn = panel === 'status' ? [] : Object.entries(builtInPanelButtons[panel]) as [BuiltInPanelButton, string][];
    return [
      ...builtIn.map(([id, label]): ContextAction => ({
        label, checkbox: true, checked: panelButtonVisible(id), run: () => togglePanelButton(id),
      })),
      ...layout.panelButtons.custom.filter((button) => button.location === panel).map((button): ContextAction => ({
        label: commandButtonLabel(button), checkbox: true, checked: button.visible,
        run: () => saveCommandButton({ ...button, visible: !button.visible }),
      })),
    ];
  }

  function panelButtonContextMenu(event: MouseEvent, panel: 'header' | 'rail' | 'formatting', row?: string) {
    const items = panelButtonItems(panel);
    const manage: ContextAction[] = panel === 'formatting' ? [] : [{ label: t('Custom buttons…'), run: () => openCommandButtons(panel) }];
    openContextMenu(event, [items, manage], { label: t('Panel buttons'), surface: panel === 'header' ? undefined : panel, row });
  }

  function statusContextMenu(event: MouseEvent) {
    openContextMenu(event, [[
      { label: layout.statusBar === 'detailed' ? t("Show simple status") : t("Show detailed status"),
        run: () => applyLayout({ ...layout, statusBar: layout.statusBar === 'detailed' ? 'simple' : 'detailed' }) },
      { label: layout.statusBarAutoHide ? t("Pin status bar") : t("Auto-hide status bar"),
        run: () => applyLayout({ ...layout, statusBarAutoHide: !layout.statusBarAutoHide }) },
      { label: t('Hide status bar'), run: () => applyLayout({ ...layout, statusBar: 'off' }) },
    ], panelButtonItems('status'), [{ label: t('Custom buttons…'), run: () => openCommandButtons('status') }],
    trustedMenuActions('status', activeItem)], { surface: 'status' });
  }

  function sidebarViewActions(): ContextAction[] {
    return availableDetailsTabs.map((tab) => ({
      label: detailsViews[tab].label, checkbox: true, checked: !layout.hiddenDetailsTabs.includes(tab),
      run: () => toggleSidebarView(tab),
    }));
  }

  async function toggleSidebarView(tab: Layout['detailsTab']) {
    const hidden = layout.hiddenDetailsTabs;
    const hiddenDetailsTabs = hidden.includes(tab) ? hidden.filter((item) => item !== tab) : [...hidden, tab];
    const selected = sidebarTab;
    const detailsTab = selected && !hiddenDetailsTabs.includes(selected) ? selected
      : availableDetailsTabs.find((item) => !hiddenDetailsTabs.includes(item)) ?? layout.detailsTab;
    const next = { ...layout, hiddenDetailsTabs, detailsTab };
    const workspace = vaultWorkspaces.find(({ name, vault }) => name === activeWorkspace?.name && vault === activeWorkspace.vault);
    if (workspace) {
      const updated = savedWorkspaces.map((saved) => saved === workspace
        ? { ...saved, layout: { ...(saved.layout ?? layout), hiddenDetailsTabs } } : saved);
      writeSavedWorkspaces(updated);
      savedWorkspaces = updated;
    }
    const focused = document.activeElement;
    temporaryDetailsTab = undefined;
    applyLayout(next);
    if (focused?.closest('#dock-details')) {
      await tick();
      if (!focused.isConnected || focused.closest('[hidden]')) focusSidebarTab();
    }
  }

  function sidebarContextMenu(event: MouseEvent, panel: Panel, groups: ContextMenuItem[][] = [], row?: string) {
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const dock = layout.panels[panel];
    const visible = panel === 'explorer' ? explorer || autoExplorer : linksPanel || autoDetails;
    const autoHide = dock.visible && dock.autoHide;
    const oppositeSide = dock.side === 'left' ? 'right' : 'left';
    const visibility: ContextAction[] = visible ? [
      { label: t('Hide sidebar'), run: () => updateDock(panel, { visible: false, autoHide: false }) },
    ] : [{ label: t('Show sidebar'), run: () => updateDock(panel, { visible: true, autoHide: false }) }];
    openContextMenu(event, [...groups, panel === 'details' ? sidebarViewActions() : [], [
      { label: autoHide ? t("Pin sidebar") : t("Auto-hide sidebar"), run: () => updateDock(panel, { visible: true, autoHide: !autoHide }) },
      ...visibility,
      { label: oppositeSide === 'left' ? t('Dock sidebar on the left') : t('Dock sidebar on the right'), run: () => updateDock(panel, { side: oppositeSide }) },
    ]], { surface: panel, row });
  }

  function linkContextActions(link?: VaultLink): ContextAction[] {
    if (!link) return [];
    if (link.tag) return tagActions(link.target).flat();
    const missing = link.wiki && model.missingWikiNote(link.from ?? activeItem, link.target);
    const actions: ContextAction[] = [{ label: missing ? t("Create linked note…") : t("Open link"), run: () => navigate(link) }];
    if (contextMenuMode === 'advanced') actions.push({ label: t('Copy link target'), run: () => copy(link.target) });
    return actions;
  }

  function noteLink(path: string, fragment = '', title = noteTitle(path)) {
    const label = title.replace(/[\\[\]]/g, '\\$&');
    const target = path.split('/').map(encodeURIComponent).join('/');
    const anchor = fragment ? `#${encodeURIComponent(fragment)}` : '';
    return `[${label}](</${target}${anchor}>)`;
  }

  function copyNoteLink(path: string, fragment = '', title = noteTitle(path)) {
    return copy(noteLink(path, fragment, title));
  }

  function headingBookmark(section: Section): BookmarkTarget {
    return { kind: 'heading', path: activePath, section: section.id, title: section.title };
  }

  function sectionFragment(markdown: string, outline: readonly Section[], section: Section) {
    let fragment = headingId(section.title);
    if (fragment && noteFragment(markdown, fragment)?.from !== section.from) {
      const chain = [fragment];
      for (let parent = section.parent; parent !== null;) {
        const ancestor = outline.find(({ from }) => from === parent);
        if (!ancestor) break;
        chain.unshift(headingId(ancestor.title));
        parent = ancestor.parent;
      }
      fragment = chain.filter(Boolean).join('#');
    }
    return noteFragment(markdown, fragment)?.from === section.from ? fragment : undefined;
  }

  function outlineContextMenu(event: MouseEvent, section: Section, index: number) {
    const path = activePath;
    const markdown = draft;
    const outline = currentOutline();
    const current = outline.find(({ id }) => id === section.id);
    if (!current) return;
    const fragment = sectionFragment(markdown, outline, current);
    const target = headingBookmark(section);
    sidebarContextMenu(event, 'details', [[
      { label: t('Jump to heading'), run: () => jumpFromOutline(section, index) },
      { label: t('Copy heading link'), disabled: !fragment,
        run: () => copyNoteLink(path, fragment, section.title) },
      { label: t('Copy section Markdown'), run: () => copy(markdown.slice(current.from, current.to).trimEnd()) },
      { label: bookmarkIds.has(bookmarkId(target)) ? t("Remove heading bookmark") : t("Bookmark heading"), run: () => toggleBookmark(target) },
    ]], section.id);
  }

  function noteLinksContextMenu(event: MouseEvent, panelActions: ContextAction[], entry?: NoteOccurrence | OutgoingOccurrence) {
    const actions: ContextAction[] = [];
    if (entry) {
      actions.push({ label: t('Jump to occurrence'), disabled: model.busy, run: () => jumpToOccurrence(entry) });
      if ('external' in entry) {
        const link = { ...entry.link, from: entry.path };
        const canCreate = link.wiki && model.missingWikiNote(entry.path, link.target);
        if (entry.destination || entry.external || entry.project || canCreate) {
          actions.push({ label: entry.destination || entry.project ? t('Open link target') : entry.external ? t("Open in browser") : t("Create linked note…"),
            disabled: model.busy, run: () => navigate(link) });
        }
        actions.push({ label: t('Copy link target'), run: () => copy(link.target) });
      } else {
        actions.push({ label: t('Open source in other pane'), disabled: model.busy, run: () => openInOtherPane(entry.path) },
          { label: t('Copy source note link'), run: () => copyNoteLink(entry.path) });
      }
      actions.push({ label: t('Copy excerpt'), run: () => copy(`${entry.before}${entry.match}${entry.after}`.trim()) });
    }
    sidebarContextMenu(event, 'details', [actions, panelActions], entry && JSON.stringify([entry.path, entry.from]));
  }

  function fileBookmarkAction(path: string, kind: 'file' | 'folder' = 'file'): ContextAction {
    const target: BookmarkTarget = { kind, path };
    return {
      label: bookmarkIds.has(bookmarkId(target)) ? t("Remove bookmark") : kind === 'folder' ? t('Bookmark folder') : t("Bookmark file"),
      run: () => toggleBookmark(target),
    };
  }

  function fileInfoActions(path: string, folder = false): ContextAction[] {
    return model.vault && !model.vault.synced ? [{
      label: folder ? t('Largest Attachments') : t('File Info'), run: () => openFileInfo(path, folder),
    }] : [];
  }

  function projectPathActions(path: string): ContextAction[] {
    const vault = model.vault;
    return [
      { label: t('Copy project path'), run: () => copy(path) },
      ...(desktopWindow && vault && !vault.synced
        ? [{ label: t('Copy absolute path'), run: async () => copy(await vault.absoluteProjectPath(path)) }] : []),
    ];
  }

  function treeLocationActions({ path, kind }: VaultEntry): ContextAction[] {
    if (kind !== 'note' && kind !== 'folder') return [];
    const vault = model.vault;
    return [
      ...(desktopWindow && vault && !vault.synced ? [
        { label: t('Show in file manager'), icon: FolderOpen,
          run: () => vault.showInFileManager(path, kind === 'folder' ? 'folder' : 'file') },
      ] : []),
      ...(kind === 'folder' ? [{ label: t('Copy link'), icon: Link2, run: () => copy(`[[${folderWikiLink(path)}]]`, false) }] : []),
      ...projectPathActions(path),
    ];
  }

  function externalAttachmentActions(path: string): ContextAction[] {
    const vault = model.vault;
    if (!desktopWindow || !vault || vault.synced || !supportsExternalAttachment(path)) return [];
    return [
      { label: t('Open in default app'), run: () => vault.openAttachmentExternally(path) },
      ...(windowsDesktop ? [{ label: t('Open with…'), run: () => vault.openAttachmentExternally(path, true) }] : []),
    ];
  }

  function tabContextMenu(event: MouseEvent, index: number, tab: NoteTab) {
    if (model.busy) return;
    focusedPane = index;
    openContextMenu(event, [[
      { label: tab.pinned ? t("Unpin tab") : t("Pin tab"), run: () => setPane(index, pinTab(panes[index], tab.path)) },
      panes.length > 2
        ? { label: t('Open in pane'), actions: paneDestinations(index, (target) => openFileTab(tab.path, target, panes, 'pane')) }
        : { label: t('Open in other pane'), run: () => openInOtherPane(tab.path, index) },
      panes.length > 2
        ? { label: t('Move tab to pane'), actions: paneDestinations(index, (target) => moveNoteTab(tab.path, index, target)) }
        : { label: t('Move tab to other pane'), run: () => moveNoteTab(tab.path, index) },
      ...((desktopSyncRound?.active || model.vault?.synced) && isMarkdown(tab.path) ? [{ label: t('Sync version history'), run: () => showModal('lode-sync', undefined, tab.path) }] : []),
      ...(!mobileApp && !tab.path.startsWith(pluginTabPrefix) ? [{ label: t('Move tab to new window'), run: () => detachNoteTab(tab.path, index) }] : []),
      ...(!tab.path.startsWith(pluginTabPrefix) && isMarkdown(tab.path) ? terminalHereActions(parentPath(tab.path)) : []),
    ], !tab.path.startsWith(pluginTabPrefix) ? [
      ...fileInfoActions(tab.path), { label: t('Customize icon'), run: () => openProjectIcon(tab.path) },
    ] : [], externalAttachmentActions(tab.path), [
      { label: t('Close tab'), run: () => activateTabs(closeTab(panes[index], tab.path), index) },
    ], !tab.path.startsWith(pluginTabPrefix) && isMarkdown(tab.path) ? aiContextMenu(tab.path, 'note') : [],
    trustedMenuActions('tab', tab.path, index)]);
  }

  function searchResultContextMenu(event: MouseEvent, path: string, openResult: () => void, match?: SearchMatch) {
    if (model.busy) return;
    sidebarContextMenu(event, 'explorer', [[
      { label: match ? t("Open match") : t("Open file"), run: openResult },
      ...projectPathActions(path),
      ...(match ? [{ label: t('Copy excerpt'), run: () => copy(`${match.before}${match.text}${match.after}`.trim()) }] : []),
      fileBookmarkAction(path),
    ]]);
  }

  function bookmarkContextMenu(event: MouseEvent, bookmark: Bookmark) {
    if (model.busy) return;
    sidebarContextMenu(event, 'explorer', [[
      { label: t('Open bookmark'), run: () => openBookmark(bookmark) },
      ...(bookmark.kind === 'search' ? [{ label: t('Open as note feed'), run: () => openSearchFeed(bookmark) }] : []),
      ...(bookmark.kind === 'folder' ? [folderFeedAction(bookmark.path)] : []),
      { label: t('Remove bookmark'), run: () => toggleBookmark(bookmark) },
    ]]);
  }

  function openRenameDialog(kind: 'rename' | 'rename-folder' | 'rename-attachment', path: string) {
    managedPath = path;
    const shown = showModal(kind);
    newTitle = kind === 'rename' ? noteTitle(path) : fileName(path);
    return shown;
  }

  function openMoveDialog(paths: string[], kind: BatchFileModal = 'move') {
    moveAttachments = false;
    if (kind === 'move') paths = selectionRoots(paths);
    movePaths = kind === 'rename-pattern' ? [...paths].sort((a, b) => a.localeCompare(b)) : paths;
    renamePattern = '';
    const parent = parentPath(paths[0] ?? '');
    moveFolder = paths.every((path) => parentPath(path) === parent) ? parent : '';
    return showModal(kind);
  }

  function fileCommands(path: string): PaletteEntry[] {
    return [
      ...(desktopSyncRound?.active || model.vault?.synced ? [{ id: 'sync-note-history', title: t("Sync version history"), detail: t("Lode Sync"), icon: History,
        run: () => showModal('lode-sync', undefined, path) }] : []),
      { id: 'rename-note', title: t("Rename note"), detail: t("Project"), icon: Pencil, run: () => openRenameDialog('rename', path) },
      { id: 'move-note', title: t("Move note"), detail: t("Project"), icon: FolderOpen, run: () => openMoveDialog([path]) },
      { id: 'duplicate-note', title: t("Duplicate note"), detail: t("Project"), icon: Copy, run: () => openDuplicateDialog(path) },
      { id: 'merge-note', title: t("Merge note into another note"), detail: t("Note composer"), icon: Merge, keywords: 'combine append prepend', run: () => openMerge(path) },
      { id: 'delete-note', title: t("Delete note"), detail: t("Project"), icon: Trash2, run: () => deleteNote(path) },
    ];
  }

  function noteContextActions(): ContextAction[] {
    const path = activePath;
    const bookmark = fileBookmarkAction(path);
    if (contextMenuMode === 'simple') return [bookmark];
    return [
      { label: t('Save note'), shortcut: shortcutLabel(keyboard, 'save'), run: () => note?.flush() },
      { label: t('Copy note link'), run: () => copyNoteLink(path) },
      ...(model.vault ? [{ label: t('Set note cover…'), run: () => openNoteCover() }] : []),
      bookmark,
      { label: t('Show backlinks'), run: () => showSidebar('backlinks') },
    ];
  }

  function pluginNoteActions(path: string, surface: PluginMenuSurface = 'note'): ContextAction[] {
    if (!path && surface !== 'file-tree-root') return [];
    const declared = community.forProject(vaultKey).flatMap((plugin) => (plugin.manifest.commands ?? [])
      .filter(({ id }) => id !== 'ask' || !hasLodeAiUi(plugin))
      .filter((command) => (command.noteMenu && ['note', 'editor', 'preview'].includes(surface))
        || plugin.manifest.menus?.some((entry) => entry.command === command.id && entry.surface === surface))
      .map(({ id, title }) => ({ label: localizePluginLabel(title, !!plugin.official), run: () => runCommunityCommand(plugin, id, { path, useSelection: surface === 'editor', menu: surface }) })));
    return [...declared, ...trustedMenuActions(surface, path)];
  }

  function aiContextMenu(path: string, menu: 'note' | 'editor' | 'preview' | 'folder',
    selection?: { text: string; code: boolean; fromEditor?: boolean }): ContextMenuItem[] {
    const vault = model.vault;
    const project = vaultKey;
    if (!vault || !project || (!path && menu !== 'folder')) return [];
    const plugin = activeCommunity.find((candidate) => hasLodeAiUi(candidate)
      && community.hasPermission(candidate, project, 'ai:ask') && community.hasPermission(candidate, project, 'app:trusted'));
    if (!plugin) return [];
    const selected = selection?.text.trim() ? selection : undefined;
    const kind = menu === 'folder' ? 'folder' : !selected ? 'note' : selected.code ? 'code' : 'text';
    return lodeAiMenu(plugin, kind, async (command, initialAction) => {
      if (model.vault !== vault || !community.hasPermission(plugin, project, 'app:trusted')) return;
      await runCommunityCommand(plugin, command, { path, menu, useSelection: selection?.fromEditor ?? false }, false,
        { initialAction, selection: selected?.text });
    });
  }

  function pluginSelection(index: number, surface?: PluginContextMenuSurface) {
    const ui = paneUI[index];
    if (surface !== 'editor' && ui?.previewSelection) {
      const preview = notePaneElement(index)?.querySelector('.reading-pane');
      const selection = window.getSelection();
      if (selection && preview?.contains(selection.anchorNode) && preview.contains(selection.focusNode)) return selection.toString();
    }
    if (surface !== 'preview' && ui?.editorSelection) return ui.editor?.aiTarget()?.selection ?? '';
    return '';
  }

  function pluginActionContext(surface: PluginActionContext['surface'], path: string, index = focusedPane): PluginActionContext {
    const current = panes[index];
    const reading = current?.view ?? layout.view;
    const viewPath = path.startsWith(pluginTabPrefix) ? path : undefined;
    const kind = viewPath ? 'custom-view' : surface === 'file-tree-root' ? 'folder'
      : path ? model.entries.find((entry) => entry.path === path)?.kind ?? (isMarkdown(path) ? 'note' : 'attachment') : null;
    const selection = path && path === current?.active && !viewPath
      && (surface === 'command' || surface === 'note' || surface === 'editor' || surface === 'preview')
      ? pluginSelection(index, surface === 'command' ? undefined : surface) : '';
    return { surface, path: viewPath ? null : path || (surface === 'file-tree-root' ? '' : null),
      kind, pane: index, view: reading, selection, viewPath };
  }

  function trustedMenuActions(surface: PluginContextMenuSurface, path: string, index = focusedPane): ContextAction[] {
    const menus = trustedPlugins.menus.filter((entry) => entry.surface === surface);
    if (!menus.length || model.busy) return [];
    const context = pluginActionContext(surface, path, index);
    return menus.flatMap((menu) => menu.items(context).map(({ label, disabled, run }) =>
      ({ label, disabled, run: () => { if (!disabled && !model.busy) return run(context); } })));
  }

  function customViewContextMenu(event: MouseEvent, path: string, index: number) {
    if (!path.startsWith(pluginTabPrefix) || event.target instanceof Element
      && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const actions = trustedMenuActions('custom-view', path, index);
    if (actions.length) openContextMenu(event, [actions]);
  }

  function wordLookupActions(text: string, event: MouseEvent, context?: {
    caret?: Pick<DOMRect, 'left' | 'bottom'> | null;
    restoreFocus: () => void;
    wikipedia?: boolean;
  }): ContextAction[] {
    if (!wordLookup.installed) return [];
    const word = selectedLookupWord(text);
    const term = context?.wikipedia ? wikipediaSearchTerm(text) : undefined;
    if (!word && !term) return [];
    const origin = event.currentTarget as HTMLElement;
    const pointer = pointerContext(event);
    const bounds = context?.caret ?? origin.getBoundingClientRect();
    const anchor = {
      x: pointer ? event.clientX : bounds.left + 4,
      y: pointer ? event.clientY : bounds.bottom,
      restoreFocus: context?.restoreFocus ?? (() => origin.focus({ preventScroll: true })),
    };
    const lookup = (query: LookupQuery) => {
      lookupQuery = query;
      if (wordLookup.contextMenuDestination === 'sidebar') return openLookupPanel();
      lookupAnchor = anchor;
    };
    const actions: ContextAction[] = [];
    if (word) actions.push(
      { label: t('Define'), run: () => lookup({ word, mode: 'dictionary' }) },
      { label: t('Find synonyms'), run: () => lookup({ word, mode: 'thesaurus' }) },
    );
    if (term) {
      const wikipedia = { term, pane: focusedPane, path: activePath, project: vaultKey };
      actions.push({ label: t('Look up on Wikipedia'), run: () => { lookupAnchor = { ...anchor, wikipedia }; } });
    }
    return actions;
  }

  function imageAlignmentMenu(index: number, offset: number | undefined): ContextMenuItem[] {
    const note = model.documents.get(panes[index]?.active);
    if (offset === undefined || !note || note.outsideVersion !== undefined) return [];
    const source = note.draft;
    if (offset > source.length) return [];
    const attribute = imageAlignmentAt(source.slice(offset));
    const setAlignment = (alignment?: ImageAlignment) => {
      if (model.busy || model.documents.get(note.active) !== note || note.draft !== source || note.outsideVersion !== undefined) return;
      const to = offset + (attribute?.length ?? 0);
      const insert = alignment ? `{align=${alignment}}` : '';
      if (source.slice(offset, to) === insert) return;
      const editor = paneUI[index].editor ?? paneUI.find((ui, position) => ui.editor && panes[position]?.active === note.active)?.editor;
      if (editor) return editor.applySourceEdits([{ from: offset, to, insert }], source);
      note.change(source.slice(0, offset) + insert + source.slice(to));
    };
    return [{ label: t('Image alignment'), actions: [
      { label: t('Use default'), checked: !attribute, run: () => setAlignment() },
      { label: t('Left'), checked: attribute?.alignment === 'left', run: () => setAlignment('left') },
      { label: t('Center'), checked: attribute?.alignment === 'center', run: () => setAlignment('center') },
      { label: t('Right'), checked: attribute?.alignment === 'right', run: () => setAlignment('right') },
    ] }];
  }

  function editorContextMenu(event: MouseEvent, index: number) {
    if (model.busy || !(event.target instanceof Element)) return;
    const field = event.target;
    const cellMenu = liveTableMenu(field, modKey);
    if (cellMenu) {
      focusedPane = index;
      const { cell, groups, restoreFocus } = cellMenu;
      openContextMenu(event, [...groups, ...(!restoreFocus ? [linkContextActions(contextLink(field))] : [])], { origin: cell, restoreFocus });
      return;
    }
    if (field instanceof HTMLTextAreaElement && field.closest('.cm-live-code-body')) {
      focusedPane = index;
      const text = field.value.slice(field.selectionStart, field.selectionEnd);
      const ai = aiContextMenu(activePath, 'editor', { text, code: true });
      if (ai.length) openContextMenu(event, [textFieldContextActions(field, modKey), ai], { origin: field });
      return;
    }
    if (field.closest('input, textarea, select')) return;
    focusedPane = index;
    const image = imageAlignmentMenu(index, activeEditor?.contextImageOffset(event.target));
    const context = activeEditor?.contextActions(event, modKey, contextMenuMode, wordLookup.installed);
    if (!context) return;
    const table: ContextAction[] = context.table ? [{ label: t('Table actions…'), run: () => openPalette('commands', 'table') }] : [];
    const selection = activeEditor?.selectedRange();
    const moveSelection: ContextAction[] = selection && draft.slice(selection.from, selection.to).trim()
      ? [{ label: t('Move selection to another note'), run: () => openSelectionTransfer('move') }] : [];
    const extract: ContextAction[] = model.vault && selection ? [{ label: t('Extract selection to a new note'), run: () => openExtraction(selection) }] : [];
    if (model.vault && selection && selectedNoteListItems(draft, selection)) {
      extract.push({ label: t('Turn list items into linked notes'), run: () => extractListNotes(selection) });
    }
    const text = activeEditor?.aiTarget()?.selection ?? '';
    const ai = aiContextMenu(activePath, 'editor', { text, code: activeEditor?.aiSelectionIsCode() ?? false, fromEditor: true });
    openContextMenu(event, [image, linkContextActions(context.link), wordLookupActions(context.lookupText, event, context), ai, table, ...context.groups, [
      { label: t('Focus block'), run: () => focusMarkdownBlock(context.position, index) },
      { label: t('Bookmark block'), run: () => bookmarkCurrentBlock(context.position) }, ...moveSelection, ...extract,
    ], pluginNoteActions(activePath, 'editor'), noteContextActions(), mobileApp ? [] : [{
      label: distractionFree ? t('Leave distraction-free mode') : t('Enter distraction-free mode'),
      shortcut: shortcutLabel(keyboard, 'toggle-distraction-free'), run: toggleDistractionFree,
    }]], context);
  }

  function previewContextMenu(event: MouseEvent, index: number, block?: number | string, imageOffset?: number) {
    if (model.busy || (event.target instanceof Element && event.target.closest('input, textarea, select'))) return;
    focusedPane = index;
    const pane = event.currentTarget as HTMLElement;
    const selection = window.getSelection();
    const text = selection && pane.contains(selection.anchorNode) && pane.contains(selection.focusNode) ? selection.toString() : '';
    const common = text && selection?.rangeCount ? selection.getRangeAt(0).commonAncestorContainer : null;
    const code = Boolean((common instanceof Element ? common : common?.parentElement)?.closest('code, pre'));
    openContextMenu(event, [imageAlignmentMenu(index, imageOffset), linkContextActions(contextLink(event.target)),
      aiContextMenu(activePath, 'preview', { text, code }), [
      ...(block === undefined ? [] : [{ label: t('Focus block'), run: () => focusMarkdownBlock(block, index) }]),
      { label: t('Copy'), shortcut: `${modKey}C`, disabled: !text, run: () => copy(text) },
      { label: view === 'read' || currentUI.blockFocus ? t("Edit note") : t("Focus editor"), run: async () => {
        if (currentUI.blockFocus) return leaveBlockFocus(index, true);
        if (view === 'read') setView('live');
        await tick();
        activeEditor?.focus();
      } },
    ], wordLookupActions(text, event, text && selection?.rangeCount ? {
      caret: selection.getRangeAt(0).getBoundingClientRect(),
      restoreFocus: () => pane.focus({ preventScroll: true }),
      wikipedia: view === 'read',
    } : undefined), pluginNoteActions(activePath, 'preview'), noteContextActions()]);
  }

  function togglePreviewTask(document: NoteDocument, index: number, source: string, offset: number, checked: boolean) {
    if (editLocked || model.busy || model.documents.get(document.active) !== document || document.draft !== source) return false;
    const editor = paneUI[index].editor ?? paneUI.find((ui, position) => ui.editor && panes[position]?.active === document.active)?.editor;
    if (editor) return editor.setTask(source, offset, checked);
    const change = taskMarkerChange(source.slice(offset - 1, offset + 2), offset, checked);
    if (!change) return false;
    try {
      const changes = trustedPlugins.editTask(source, offset, checked ? 'done' : 'todo') ?? [change];
      if (!changes.length) return false;
      let next = source;
      for (const { from, to, insert } of [...changes].reverse()) next = next.slice(0, from) + insert + next.slice(to);
      document.change(next);
      return true;
    } catch (error) { uiError = message(error); return false; }
  }

  function treeSortActions(current: FolderSort | undefined, change: (sort: TreeSort) => void): ContextAction[] {
    return (Object.keys(treeSortLabels) as TreeSort[]).map((sort) => ({
      label: treeSortLabels[sort],
      checked: sort === current,
      disabled: !model.vault && sort.startsWith('created-'),
      run: () => change(sort),
    }));
  }

  function toggleTreeSortMenu(trigger: HTMLButtonElement) {
    toggleButtonMenu(trigger, t('Sort files and folders'),
      [treeSortActions(treePreferences.sort, (sort) => setTreePreferences({ ...treePreferences, sort }))], 'explorer');
  }

  function setFolderSort(folder: string, sort?: FolderSort) {
    if (sort === undefined) {
      const folders = { ...treePreferences.folders };
      delete folders[folder];
      setTreePreferences({ ...treePreferences, folders });
      return;
    }
    const previous = folderSorting.get(folder);
    const order = previous?.order ?? (sort === 'manual'
      ? sortTreeChildren(treeEntries.filter(({ path }) => parentPath(path) === folder), previous?.sort ?? treePreferences.sort)
        .map(({ path }) => path)
      : undefined);
    setTreePreferences({ ...treePreferences, folders: { ...treePreferences.folders, [folder]: { sort, order } } });
  }

  function folderSortMenu(folder: string): ContextMenuItem {
    const sort = folderSorting.get(folder)?.sort;
    return {
      label: folder ? t('Sort this folder') : t('Sort project root'),
      actions: [
        { label: t('Use project sort'), checked: sort === undefined, run: () => setFolderSort(folder) },
        { label: t('Manual order'), checked: sort === 'manual', run: () => setFolderSort(folder, 'manual') },
        ...treeSortActions(sort, (next) => setFolderSort(folder, next)),
      ],
    };
  }

  function reorderTreeEntry(source: string, target: string, after: boolean) {
    const folder = parentPath(source);
    const preference = folderSorting.get(folder);
    if (workspaceBusy || source === target || parentPath(target) !== folder || preference?.sort !== 'manual') return;
    const order = sortTreeChildren(model.entries.filter(({ path }) => parentPath(path) === folder), 'manual', preference.order)
      .map(({ path }) => path);
    const from = order.indexOf(source);
    const to = order.indexOf(target);
    if (from < 0 || to < 0) return;
    const index = to + Number(after) - Number(from < to);
    if (index === from) return;
    order.splice(from, 1);
    order.splice(index, 0, source);
    setTreePreferences({ ...treePreferences, folders: { ...treePreferences.folders, [folder]: { sort: 'manual', order } } });
  }

  function treeReorderActions(path: string): ContextAction[] {
    const folder = parentPath(path);
    const preference = folderSorting.get(folder);
    if (preference?.sort !== 'manual') return [];
    const folderNote = selectionCheckboxes ? undefined : folderNotes?.get(folder)?.path;
    const siblings = sortTreeChildren(visibleTree.filter((entry) =>
      parentPath(entry.path) === folder && (entry.path !== folderNote || entry.path === revealFolder.target)), 'manual', preference.order);
    const index = siblings.findIndex((entry) => entry.path === path);
    if (index < 0) return [];
    return ([-1, 1] as const).flatMap((step) => {
      const neighbor = siblings[index + step];
      return neighbor ? [{ label: step < 0 ? t('Move up in folder') : t('Move down in folder'),
        run: () => reorderTreeEntry(path, neighbor.path, step > 0) }] : [];
    });
  }

  function treeCreationActions(parent: string): ContextAction[] {
    return model.vault && !model.busy ? [
      { label: t('New note'), run: () => openNewNoteDialog(parent) },
      { label: t('New folder'), run: () => openNewFolderDialog(parent) },
    ] : [];
  }

  function treeRootContextMenu(event: MouseEvent) {
    sidebarContextMenu(event, 'explorer', [treeCreationActions(''), [folderPreviewAction(''), folderFeedAction(''), folderSortMenu(''), ...fileInfoActions('', true)],
      terminalHereActions(''), pluginNoteActions('', 'file-tree-root')], '');
  }

  function showFolderPreview(path: string) {
    folderPreview = { vault: model.vault, path };
  }

  function folderPreviewAction(path: string): ContextAction {
    return { label: t('Preview notes in folder'), run: () => showFolderPreview(path) };
  }

  function treeSelectionActions(entries: readonly VaultEntry[]): ContextAction[] {
    const paths = entries.map(({ path }) => path);
    const targets = entries.map(({ kind, path }): BookmarkTarget => ({ kind: kind === 'folder' ? 'folder' : 'file', path }))
      .filter((target) => !bookmarkIds.has(bookmarkId(target)));
    const vault = model.vault;
    return [
      { label: t('Move selected items'), run: () => openMoveDialog(paths) },
      { label: t('Bookmark selected items'), disabled: !targets.length, run: () => {
        bookmarks = [...targets.map((target) => ({ ...target, vault: vaultKey })), ...bookmarks];
        saveBookmarks(bookmarks);
        notify(t('Bookmarks added'));
      } },
      { label: t('Copy selected paths'), run: () => copy(paths.join('\n')) },
      ...(vault ? [{ label: vault.synced ? t('Delete selected notes from Sync') : t('Move selected items to Trash'),
        disabled: vault.synced && entries.some(({ kind }) => kind !== 'note'), run: () => trashTreeSelection(vault, entries) }] : []),
    ];
  }

  const offlineBatches = new WeakSet<MobileSyncVault>();
  async function keepAttachmentsOffline(vault: MobileSyncVault, path: string, folder: boolean) {
    if (model.vault !== vault || offlineBatches.has(vault)) return;
    offlineBatches.add(vault);
    try {
      const { entries, resolver } = model;
      const selected = entries.filter(file => folder ? pathInFolder(file.path, path) : file.path === path);
      const targets = new Set(selected.filter(file => file.kind === 'attachment').map(file => file.path));
      let failed = 0;
      notify(t('Checking attachments…'));
      for (const file of selected) {
        if (model.vault !== vault) return;
        if (file.kind !== 'note') continue;
        try {
          const source = model.documents.get(file.path)?.draft ?? await vault.readNote(file.path);
          for (const link of noteAttachmentReferences(source).links) {
            const target = resolver.resolve(file.path, link);
            if (target) targets.add(target);
          }
        } catch { failed++; }
      }
      const files = entries.filter(file => file.kind === 'attachment' && targets.has(file.path));
      const pending = files.filter(file => !file.availableOffline);
      for (const [index, file] of pending.entries()) {
        if (model.vault !== vault) return;
        notify(t('Saving attachment {current} of {total} offline…', { current: index + 1, total: pending.length }));
        try { await vault.setAttachmentOffline(file.path, true); }
        catch { failed++; }
      }
      if (model.vault !== vault) return;
      if (pending.length) await model.refreshTree();
      if (model.vault === vault) notify(failed
        ? t('Could not read or download {count} files. Try again to finish.', { count: failed })
        : t('Attachments available offline: {count}', { count: files.length }));
    } finally { offlineBatches.delete(vault); }
  }

  function treeContextMenu(event: MouseEvent, entry: VaultEntry, folder?: { open: boolean; toggle: () => void }) {
    if (model.busy) return;
    const { path, kind } = entry;
    const terminal = kind === 'folder' ? terminalHereActions(path) : kind === 'note' ? terminalHereActions(parentPath(path)) : [];
    if (selectedFiles?.has(path)) {
      sidebarContextMenu(event, 'explorer', [treeSelectionActions(selectedEntries),
        selectedFiles.size === 1 ? [...treeLocationActions(entry), ...terminal] : []], path);
      return;
    }
    const primary = folder ? [{ label: folder.open ? t("Collapse folder") : t("Expand folder"), run: folder.toggle },
       folderPreviewAction(path), folderFeedAction(path), fileBookmarkAction(path, 'folder')]
      : [{ label: t('Open'), run: () => selectFromTree(entry) },
        { label: t('Open in other pane'), run: () => openInOtherPane(path) }, fileBookmarkAction(path)];
    if (folder && folderNotes && !selectionCheckboxes) {
      const note = folderNotes.get(path);
      if (note) primary.push({ label: t('Open folder note'), run: () => selectFromTree(note) },
        { label: t('Reveal folder note file'), run: async () => {
          revealInFiles(note.path, 'note');
          await focusFiles(note.path);
        } });
      else if (model.vault) primary.push({ label: t('Create folder note'), run: () => openNewFolderNoteDialog(path) });
    }
    const ai = kind === 'note' || kind === 'folder' ? aiContextMenu(path, kind) : [];
    const extra: ContextAction[] = [];
    if (contextMenuMode === 'advanced') {
      if (kind === 'note') extra.push({ label: t('Copy note link'), run: () => copyNoteLink(path) });
      if (kind !== 'note' && kind !== 'folder') extra.push(...projectPathActions(path));
      const vault = model.vault;
      if (kind === 'attachment' && vault) extra.push({ label: t('Save a copy'), run: () => saveAttachmentCopy(vault, path) });
    }
    const management: ContextAction[] = [];
    if (model.vault) {
      const vault = model.vault;
      if (kind === 'note') management.push(...fileCommands(path).map(({ title, run }) => ({ label: title, run })));
      if (desktop && folder) {
        const paths = model.entries.filter((entry) => entry.kind === 'note' && pathInFolder(entry.path, path)).map((entry) => entry.path);
        if (paths.length) management.push({ label: t('Export folder as PDF'), run: () => openGroupExport(paths, fileName(path)) });
      }
      if (kind === 'attachment') management.push(
        ...externalAttachmentActions(path),
        ...(vault instanceof MobileSyncVault ? [{ label: t('Rename attachment'), run: () => openRenameDialog('rename-attachment', path) }] : []),
        { label: t('Move file'), run: () => openMoveDialog([path]) },
        { label: t('Delete attachment'), run: () => confirmAttachmentTrash(vault, [path], false) });
      if ((kind === 'folder' || kind === 'note') && vault instanceof MobileSyncVault) {
        management.unshift({ label: t('Keep attachments offline'), disabled: offlineBatches.has(vault),
          run: () => keepAttachmentsOffline(vault, path, kind === 'folder') });
      }
      if (kind === 'attachment' && vault instanceof MobileSyncVault) {
        management.unshift({
          label: entry.availableOffline ? t("Remove offline copy") : t("Keep offline"),
          run: async () => {
            if (model.vault !== vault) return;
            await vault.setAttachmentOffline(path, !entry.availableOffline);
            if (model.vault === vault) await model.refreshTree();
          },
        });
      }
      if (folder) management.push({ label: t('Rename folder'), run: () => openRenameDialog('rename-folder', path) },
        { label: t('Move folder'), run: () => openMoveDialog([path]) });
      if (folder && vault.synced && !model.entries.some((entry) => pathInFolder(entry.path, path) && entry.path !== path)) {
        management.push({ label: t('Delete empty folder'), run: async () => {
          if (!await confirm(t("Delete the empty folder “{name}” from Sync?", { name: fileName(path) }), {
            title: t('Delete empty folder'), kind: 'warning', okLabel: t('Delete from Sync'), cancelLabel: t('Cancel'),
          }) || model.vault !== vault) return;
          await vault.removeEmptyFolder(path);
          await model.refreshTree();
        } });
      }
    }
    if (folder) management.push({ label: hiddenFolders.has(path) ? t("Unhide folder") : t("Hide folder"), run: () => toggleHiddenFolder(path) });
    if (kind === 'note') management.push({ label: hiddenFolders.has(path) ? t('Unhide note') : t('Hide note'), run: () => toggleHiddenFolder(path, true) });
    sidebarContextMenu(event, 'explorer', [treeCreationActions(folder ? path : parentPath(path)), [...primary, ...terminal],
      treeLocationActions(entry),
      [...(folder ? [folderSortMenu(path)] : []), ...treeReorderActions(path)],
      [...fileInfoActions(path, kind === 'folder'), { label: t('Customize icon'), run: () => openProjectIcon(path, kind === 'folder') }],
      ai, pluginNoteActions(path, kind), pluginNoteActions(path, 'file-tree'), extra, management], path);
  }

  function formContextMenu(event: MouseEvent) {
    if (currentModal === 'terminal') return;
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.disabled || field.selectionStart === null) return;
    openContextMenu(event, [textFieldContextActions(field, modKey)], { origin: field });
  }

  async function chooseContextAction(action: ContextAction) {
    const request = menuRequest;
    menuRequest = undefined;
    request?.restoreFocus();
    try { await action.run(); }
    catch (error) {
      if (currentModal) modalError = message(error);
      else uiError = message(error);
    }
  }

  function shortcuts(event: KeyboardEvent) {
    if (pluginModal || document.querySelector('.confirmation-dialog[open], .image-paste-dialog[open]')) return;
    if (event.target instanceof Element && event.target.closest('.loose-file-viewer')) return;
    if (event.target instanceof Element && event.target.closest('.note-embed-editor')) return;
    if (event.key === 'Escape' && event.target instanceof Element && event.target.closest('.reading-find input')) return;
    if (lookupAnchor && !currentModal && event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      closeLookup(true);
      return;
    }
    if (event.target instanceof HTMLInputElement && event.target.hasAttribute('data-shortcut-capture')) return;
    if (event.code === 'F12' && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) {
        styleManager.reset();
        notify(t('Community themes and CSS snippets paused. Resume in Appearance.'));
      }
      return;
    }
    if (event.target instanceof HTMLInputElement && event.target.classList.contains('note-title-input')) return;
    if (currentModal === 'terminal') {
      if (event.key === 'Escape' && event.shiftKey && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
      }
      return;
    }
    if (event.defaultPrevented || guidedTourOpen || presentation || exportBusy || settingsTransferBusy || currentModal === 'keyboard') return;
    if (!currentModal && !menuRequest && activeEditor?.claimsVimShortcut(event)) return;
    if (event.key === 'Escape' && !event.isComposing && currentModal === 'recent-vaults' && !mobileApp
        && !menuRequest && !model.managingFiles && projectPicker?.dismissRecent()) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && !event.isComposing && !currentModal && !menuRequest && !drawer
        && currentUI.blockFocus && event.target instanceof Element && event.target.closest('.block-focus-pane')) {
      event.preventDefault();
      void leaveBlockFocus();
      return;
    }
    if (distractionFree && event.key === 'Escape' && !event.isComposing && !currentModal && !menuRequest &&
        !notePaneElement()?.querySelector('.cm-search, .slash-menu, .wiki-menu')) {
      event.preventDefault();
      event.stopPropagation();
      void leaveDistractionFree();
      return;
    }
    const key = eventChord(event);
    if (!key) return;
    const shortcut = shortcutsByKey.get(key);
    const previous = defaultShortcuts.get(key);
    // Keep the system clipboard event for the physical paste shortcut, including rich data and files.
    if (key === 'Mod+v' && (!shortcut || shortcut.id === 'paste-normal')) return;
    const paneShortcut = shortcut ?? previous;
    if (paneShortcut && ('direction' in paneShortcut || 'paneIndex' in paneShortcut) && menuRequest) return;
    if (paneShortcut && 'direction' in paneShortcut && (panes.length === 1 ||
        (key === 'Alt+ArrowUp' || key === 'Alt+ArrowDown') && event.target instanceof Element && event.target.closest('.outline-jump.reorderable'))) return;
    if (!shortcut) {
      if (previous?.group === 'App' || (previous?.group === 'Editor' && event.target instanceof Element &&
          activeEditor?.shortcutTarget(previous.id, event.target))) event.preventDefault();
      else if (!currentModal && !menuRequest && !model.busy && trustedPlugins.runHotkey(key, event)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    const { id, group } = shortcut;
    const command = paletteCommands.find((entry) => entry.id === id);
    if (group === 'Editor') {
      if (currentModal || model.busy) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (id === 'find' && (view === 'read' || currentUI.blockFocus) && target.closest('.reading-pane, .block-focus-pane') && findInActiveNote()) {
        event.preventDefault();
        if (!event.repeat && command) recordPaletteCommand(command);
        return;
      }
      const outlineUndo = (id === 'undo' || id === 'redo') && target.closest('.outline') && activeEditor?.restoreOrder(id === 'redo');
      if (outlineUndo || activeEditor?.runShortcut(id, target, event.repeat)) {
        event.preventDefault();
        if (!event.repeat && command && !command.unavailable) recordPaletteCommand(command);
      }
      return;
    }
    if (currentModal && id !== 'palette' && id !== 'commands' && id !== 'save' && id !== 'fullscreen') return;
    if (model.managingFiles || command?.unavailable) {
      if (command?.unavailable && defaultShortcuts.has(key)) event.preventDefault();
      return;
    }
    if (group === 'Editor commands' &&
        (!(event.target instanceof Element) || !activeEditor?.shortcutTarget('overwrite', event.target))) return;
    if (id === 'note-page-down' || id === 'note-page-up' || id === 'note-top' || id === 'note-bottom') {
      if (scrollNote(id)) {
        event.preventDefault();
        if (command && !event.repeat) recordPaletteCommand(command);
      }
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
      : command?.run;
    if (!run) return;
    event.preventDefault();
    void Promise.resolve().then(async () => {
      if (command) await executePaletteCommand(command, run);
      else await run();
    }).catch((error) => uiError = message(error));
  }

  $effect(() => {
    if (!desktopWindow) return;
    const vault = model.vault;
    const request = {
      action: 'workspace', root: vault?.root ?? null, name: vault?.name ?? '',
      local: !!vault && !vault.synced, detached: !!detachedToken,
      tabs: panes.flatMap(({ tabs }) => tabs.map(({ path }) => path).filter((path) => !path.startsWith(pluginTabPrefix))),
    };
    projectRegistration = projectRegistration.then(() => invoke('loose_file', { request })).catch(() => {});
  });

  async function refreshFilePicker() {
    await projectRegistration;
    const state = await invoke<FilePickerState | null>('loose_file', { request: { action: 'pickerState' } });
    if (state) filePickerState = state;
  }

  async function openFolder() {
    if (desktopWindow) void refreshFilePicker().catch((error) => {
      if (currentModal === 'recent-vaults') modalError = message(error);
    });
    await showModal('recent-vaults');
  }

  function finishFilePicker() {
    if (currentModal === 'recent-vaults') closeModal();
  }

  async function focusOpenProject(label: string) {
    try {
      if (label !== getCurrentWindow().label) {
        await invoke('loose_file', { request: { action: 'focusProject', label } });
      }
      finishFilePicker();
    } catch (error) {
      modalError = message(error);
      await refreshFilePicker().catch(() => {});
    }
  }

  async function forgetRecentFile(path: string) {
    try {
      await invoke('loose_file', { request: { action: 'forget', path } });
      await refreshFilePicker();
    } catch (error) { modalError = message(error); }
  }

  async function openRecentProjects() {
    await openFolder();
    if (currentModal === 'recent-vaults') await projectPicker?.showRecent();
  }

  function favoriteProject(root: string) {
    modalError = '';
    try { favoriteVaults = toggleFavoriteVault(root); }
    catch (error) { modalError = t("Could not save project favorites. {reason}", { reason: message(error) }); }
  }

  function openRecentProjectActions(event: MouseEvent, project: DesktopVault) {
    modalError = '';
    openContextMenu(event, [[
      { label: t('Show in file manager'), icon: FolderOpen, run: () => project.showInFileManager() },
      { label: t('Copy path'), icon: Copy, run: () => copy(project.root, false) },
      { label: t('Forget project'), icon: X, run: async () => {
        try { forgetVault(project.root); }
        finally {
          recentVaults = loadRecentVaults();
          favoriteVaults = loadFavoriteVaults();
          await projectPicker?.showRecent();
        }
      } },
    ]], { label: t('Actions for {name}', { name: project.name }) });
  }

  function submitProjectLinkAlias(event: SubmitEvent) {
    event.preventDefault();
    if (!vaultKey || model.busy) return;
    try {
      saveProjectLinkAlias(vaultKey, newTitle.trim());
      closeModal();
    } catch (error) { modalError = message(error); }
  }

  async function copyProjectNoteLink() {
    if (!model.vault || !activePath) return;
    const { root, name } = model.vault;
    const aliases = loadProjectLinkAliases();
    const project = aliases.get(root) ?? name;
    if (!validProjectLinkName(project)) throw new Error(t('Set a project link alias to link to this project.'));
    if (resolveLinkedProject(project, linkableProjects, aliases) !== root) {
      throw new Error(t('This project name is already used as an alias. Set a unique project link alias.'));
    }
    const path = activePath.split('/').map(encodeURIComponent).join('/');
    const title = noteTitle(activePath);
    const label = /[\[\]|\r\n]/u.test(title) ? '' : `|${title}`;
    await copy(`[[${project}::/${path}${label}]]`);
  }

  async function openInNewProjectWindow(recent?: string) {
    if (!desktopWindow || model.busy) return;
    model.busy = model.managingFiles = true;
    modalError = '';
    try {
      const vault = await model.selectProjectFolder(recent);
      if (!vault) return;
      await launchProjectWindow(vault.root);
      if (currentModal === 'recent-vaults') closeModal();
    } catch (error) {
      const issue = `${t('Could not open a new project window.')} ${message(error)}`;
      if (currentModal === 'recent-vaults') modalError = issue;
      else uiError = issue;
    } finally { model.busy = model.managingFiles = false; }
  }

  async function openNewWorkspace() {
    try { await invoke('open_project_window'); }
    catch (error) { uiError = `${t('Could not open a new project window.')} ${message(error)}`; }
  }

  async function cloneGitProject(remote: string, name: string, branch: string, source?: string) {
    if (!desktopWindow || model.busy || recordingPhase) return null;
    modalError = '';
    let root: string | null = null;
    try {
      model.busy = model.managingFiles = true;
      if (!await model.prepareToLeave()) return null;
      root = await invoke<string | null>('clone_git_project', {
        remote, name, branch, source, dialogTitle: t('Choose where to create the project'),
      });
    } catch (error) {
      modalError = message(error);
    } finally {
      model.busy = model.managingFiles = false;
    }
    if (root && !source) await switchVault(undefined, undefined, root);
    return root;
  }

  async function importGitFiles(source: string, destination: string, selected: ImportFile[]) {
    if (model.busy || model.vault?.root !== source) throw new Error(t('Reopen the original project to import its files.'));
    try {
      model.busy = model.managingFiles = true;
      return await invoke<number>('apply_git_import', { source, destination, selected });
    } finally {
      model.busy = model.managingFiles = false;
    }
  }

  async function recoverGitHistory(source: string, destination: string) {
    if (model.busy || model.vault?.root !== source) throw new Error(t('Reopen the original project to recover its Git history.'));
    try {
      model.busy = model.managingFiles = true;
      return await invoke<number>('recover_git_history', { source, destination });
    } finally {
      model.busy = model.managingFiles = false;
    }
  }

  async function openSampleProject() {
    if (!desktop || model.busy || mobileProjectBusy || recordingPhase) return;
    modalError = '';
    const previousRoot = sampleProjectRoot;
    const entries = loadSampleProject(!previousRoot);
    try {
      model.busy = model.managingFiles = true;
      let project: { root: string; created: boolean };
      try {
        if (!await model.prepareToLeave()) return;
        project = await invoke('open_sample_project', { entries });
      } finally { model.busy = model.managingFiles = false; }
      const { root, created } = project;
      const start = entries.find(({ id }) => id === firstSampleNote)?.path;
      await switchVault(undefined, undefined, root, start);
      if (model.vault?.root !== root) throw new Error(model.error || t('The sample project could not be opened.'));
      sampleProjectRoot = root;
      try { localStorage.setItem(sampleProjectRootKey, root); }
      catch { /* The folder is available for this session. */ }
      if (created && !previousRoot) restoreSamplePreferences(root);
    } catch (error) {
      const issue = t("Could not open the sample project. {reason}", { reason: message(error) });
      if (currentModal === 'recent-vaults') modalError = issue;
      else uiError = issue;
    }
  }

  function restoreSamplePreferences(root: string) {
    try {
      treePreferences = loadTreePreferences(null);
      writeTreePreferences(root, treePreferences);
      bookmarks = normalizeBookmarks([...bookmarks.filter(({ vault }) => vault === null).map((item) => ({ ...item, vault: root })), ...bookmarks]);
      saveBookmarks(bookmarks);
      const existing = new Set(savedWorkspaces.filter(({ vault }) => vault === root).map(({ name }) => name.toLowerCase()));
      const copiedWorkspaces = savedWorkspaces.filter(({ vault, name }) => vault === null && !existing.has(name.toLowerCase()));
      if (copiedWorkspaces.length) {
        savedWorkspaces = [...savedWorkspaces, ...copiedWorkspaces.map((workspace) => ({ ...workspace, vault: root }))];
        try { writeSavedWorkspaces(savedWorkspaces); }
        catch (error) { uiError = t("Could not save the copied workspaces. {reason}", { reason: message(error) }); }
      }

      const headings = { ...theme.headings };
      let copiedColors = false;
      for (const { path } of model.notes) {
        for (const mode of ['light', 'dark']) {
          const sampleKey = JSON.stringify([mode, null, path]);
          const projectKey = JSON.stringify([mode, root, path]);
          if (!headings[sampleKey] || headings[projectKey]) continue;
          headings[projectKey] = headings[sampleKey];
          copiedColors = true;
        }
      }
      if (copiedColors) updateTheme({ ...theme, headings });
    } catch (error) { uiError = t("Could not move sample project preferences. {reason}", { reason: message(error) }); }
  }

  async function openMobileZipPreview() {
    if (model.busy || mobileProjectBusy) return;
    mobileProjectBusy = true;
    mobileProjectStatus = modalError = '';
    try {
      const result = await previewMobileProjectZip();
      if (!result) return;
      if (currentModal !== 'recent-vaults') {
        dismissMobileZipPreview();
        return;
      }
      mobileZipPreview = result.paths;
      mobileZipName = t('Restored project');
      mobileZipShown = 100;
    } catch (error) { modalError = message(error); }
    finally { mobileProjectBusy = false; }
  }

  function dismissMobileZipPreview() {
    mobileZipPreview = undefined;
    void closeMobileProjectZipPreview().catch(() => {});
  }

  async function manageMobileProject(action: 'open' | 'create' | 'restore_zip' | 'export', name: string) {
    if (model.busy || mobileProjectBusy) return;
    if (recordingPhase) {
      const issue = t('Finish the audio recording before switching or exporting projects.');
      if (currentModal === 'recent-vaults') modalError = issue;
      else uiError = issue;
      return;
    }
    mobileProjectBusy = true;
    mobileProjectStatus = '';
    modalError = '';
    try {
      if (!await model.prepareToLeave()) throw new Error(t('Save or resolve your note changes before continuing.'));
      const result = await mobileProject(action, name.trim());
      if (!result) return;
      if (action === 'export') {
        if (currentModal === 'recent-vaults') mobileProjectStatus = result;
        else notify(result);
      }
      else {
        if (action === 'restore_zip') mobileZipPreview = undefined;
        mobileProjectBusy = false;
        await switchVault(undefined, undefined, result);
      }
    } catch (error) {
      if (currentModal === 'recent-vaults') modalError = message(error);
      else uiError = message(error);
    } finally { mobileProjectBusy = false; }
  }

  async function exportProjectArchive() {
    const vault = model.vault;
    if (!desktop || !vault || model.busy || mobileProjectBusy || exportBusy || recordingPhase) return;
    uiError = '';
    if (mobileApp && !(vault instanceof MobileSyncVault)) return manageMobileProject('export', vault.name);
    const inProjects = currentModal === 'recent-vaults';
    if (inProjects) modalError = mobileProjectStatus = '';
    mobileDeviceExport = undefined;
    exportBusy = true;
    try {
      await projectSettingsSession?.pending;
      if (model.vault !== vault) return;
      if (vault instanceof MobileSyncVault) {
        const allEditsSaved = await model.flush();
        if (model.vault !== vault) return;
        const result = await vault.exportDeviceNotes();
        if (!result) return;
        const unsaved = allEditsSaved ? '' : ' ' + t('Some open editor changes could not be saved and may be missing.');
        if (inProjects) {
          mobileDeviceExport = result;
          mobileProjectStatus = result.saved + unsaved;
        } else {
          const report = result.unavailableAttachments.length || result.attachmentWarnings.length
            ? ' ' + t('See the attachment report inside the ZIP.') : '';
          notify(result.saved + unsaved + report);
        }
      } else {
        if (!await model.prepareToLeave()) throw new Error(t('Save or resolve your note changes before continuing.'));
        if (model.vault !== vault) return;
        if (await invoke<boolean>('export_project_archive', { root: vault.root })) notify(t('Project archive exported'));
      }
    } catch (error) {
      if (inProjects) modalError = message(error);
      else uiError = message(error);
    } finally { exportBusy = false; }
  }

  async function openMobileSyncWorkspace(project: MobileSyncProject) {
    const vault = new MobileSyncVault(project);
    await switchVault(undefined, undefined, vault);
    if (model.vault?.root !== vault.root) throw new Error(model.error || t('Could not open the synced project.'));
    if (currentModal === 'lode-sync' || currentModal === 'recent-vaults') closeModal();
    wakeMobileSync();
  }

  // Only persist panes once they belong to the newly opened project.
  let tabSessionVault = $state.raw<DesktopVault>();
  $effect(() => {
    if (tabSessionVault && tabSessionVault === model.vault) {
      rememberProjectTabs(tabSessionVault.root, panes, focusedPane, trustedLayout);
    }
  });

  async function switchVault(recent?: string, requested?: string | { projectNote: string }, grantedRoot?: string | DesktopVault, preferredNote?: string): Promise<void> {
    if (recordingPhase) {
      notify(t('Finish the audio recording before switching projects.'));
      return;
    }
    if (!desktop) {
      uiError = t('Open the Lode desktop app to select a local folder.');
      return;
    }
    if (recent && recent === sampleProjectRoot && !requested && !grantedRoot) return openSampleProject();
    const previous = model.vault;
    uiError = '';
    modalError = '';
    if (layout.view !== 'read' && (typeof requested !== 'string' || isMarkdown(requested))) void loadEditor().catch(() => {});
    await projectSettingsSession?.pending;
    await model.openFolder(recent, requested, grantedRoot, preferredNote);
    if (previous !== model.vault) {
      leaveFocusMode();
      activeWorkspace = undefined;
      temporaryDetailsTab = undefined;
      searchClient.destroy();
      searchWorkerStarted = false;
      vaultQuery = '';
      vaultSearchMatchCase = false;
      const path = model.documents.keys().next().value;
      panes = [path ? openTab(notePane(), path) : notePane()];
      trustedLayout = undefined;
      focusedPane = 0;
      changeTreeSelection();
      selectedTag = '';
      tagScope = 'project';
      treePreferences = { ...loadTreePreferences(vaultKey), ...activeProjectSettings?.tree };
      attachmentJob?.abort();
      attachmentJob = attachmentReport = undefined;
      attachmentScanError = '';
      if (treePreferences.attachmentCheckMinutes) void checkAttachments();
      showHiddenFolders = false;
      revealFolder = { path: '' };
      if (model.vault) recentVaults = rememberVault(recentVaults, model.vault.root);
      paneUI.forEach((ui) => ui.reset());
      if (model.vault && !detachedToken && !secondaryWorkspace) {
        const vault = model.vault;
        const session = !requested && readProjectTabs(vault.root);
        if (session) {
          const files = new Set(model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path));
          const restored = restoreWorkspace(session, files);
          if (!restored.missing || restored.panes.some((pane) => pane.tabs.length)) {
            await changePanes(restored.panes, session.focused, session.paneTree ?? null);
          }
        }
        tabSessionVault = vault;
      }
      lastGrant = null;
      if (currentModal === 'recent-vaults') closeModal();
    } else if ((currentModal === 'recent-vaults' || currentModal === 'capture') && model.error) {
      modalError = model.error;
    }
  }

  async function startRecording() {
    const vault = model.vault;
    if (!audioRecordingAvailable || !vault?.storageCapabilities.recordAudio || !activePath || model.busy || recordingPhase) return;
    recordingNote = activePath;
    recordingPhase = 'permission';
    uiError = '';
    let path = '';
    try {
      const folder = attachmentFolder(recordingNote, treePreferences.attachments);
      recording = await recordAudio(vault, folder, () => { recordingPhase = 'saving'; });
      recordingPhase = 'recording';
      if (mobileApp && document.hidden) recording.stop();
      path = await recording.result;
      await attachmentWrite?.catch(() => undefined);
      await model.linkRecording(recordingNote, path);
      notify(t('Audio recording saved'));
    } catch (error) {
      uiError = path ? t("Saved {path}. Could not save the note link. {reason}", { path, reason: message(error) }) : message(error);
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

  function changeTreeSelection(paths?: ReadonlySet<string>) {
    if (!paths) selectionCheckboxes = false;
    selectedFiles = selectionCheckboxes || paths?.size ? paths : undefined;
  }

  function hiddenInTree(path: string) {
    for (let item = path; item; item = parentPath(item)) if (hiddenFolders.has(item)) return true;
    return false;
  }

  function setTreePreferences(next: TreePreferences) {
    treePreferences = next;
    if (!saveActiveProjectSettings('tree')) writeTreePreferences(vaultKey, next);
  }

  function setAttachmentLocation(location: AttachmentLocation) {
    setTreePreferences({ ...treePreferences, attachments: location });
  }

  async function openAttachmentSettings() {
    await showModal('project-files');
    dialog.querySelector<HTMLSelectElement>('#attachment-location')?.focus();
  }

  function changeAttachmentCheckInterval(minutes: AttachmentCheckInterval) {
    treePreferences = { ...treePreferences, attachmentCheckMinutes: minutes };
    writeTreePreferences(vaultKey, { ...(activeProjectSettings ? loadTreePreferences(vaultKey) : treePreferences), attachmentCheckMinutes: minutes });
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
      if (!job.signal.aborted && model.vault === vault) attachmentScanError = t("Could not check attachments. {reason}", { reason: message(error) });
    } finally {
      if (attachmentJob === job) attachmentJob = undefined;
    }
  }

  async function openInspectionFile(path: string) {
    modalError = '';
    if (await openFileTab(path)) closeModal();
    else modalError = model.error || t('Could not open the file. Close a tab or refresh the project and try again.');
  }

  function openFileInfo(path: string, folder = false, gallery = false) {
    const vault = model.vault;
    if (!vault || vault.synced || model.busy) return;
    fileInfoTarget = { vault, path, folder, gallery };
    return showModal(gallery ? 'attachment-gallery' : folder ? 'largest-attachments' : 'file-info');
  }

  function revealContainingFolder(path: string) {
    closeModal();
    revealInFiles(path, 'folder');
    void focusFiles(path);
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
      if (count) notify(count === 1 ? t('Attachment saved') : t("Saved {count} attachments", { count }));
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
    if (editLocked || !model.vault || model.busy) return;
    const files = transferAttachments(event.dataTransfer);
    if (!files.length) { notify(t('Drop files to attach them to this note.')); return; }
    focusedPane = index;
    const editor = paneUI[index].editor;
    if (event.target instanceof Element && event.target.closest('.cm-editor') && editor?.attachFiles(files, { x: event.clientX, y: event.clientY })) return;
    void importAttachments(document, files);
  }

  async function openDesktopDrop(id: number, paths: string[], position: { x: number; y: number }) {
    const point = { x: position.x / devicePixelRatio, y: position.y / devicePixelRatio };
    const target = document.elementFromPoint(point.x, point.y);
    const modal = currentModal;
    const pdfTarget = modal === 'paste' ? dialog : undefined;
    const pluginTarget = target?.closest('[data-plugin-package-drop]');
    const attaching = !modal && target?.closest('.note-panes') && !paths.some((path) => /\.(?:md|markdown)$/i.test(path));
    const dropTarget = pdfTarget ?? pluginTarget ?? (attaching ? target : undefined);
    const open = !dropTarget;
    try {
      if (!dropTarget || (attaching && model.busy)) return;
      // WebView2 gives Tauri the paths instead of firing an HTML file drop.
      // Pass the dropped bytes back to the existing attachment, PDF and plugin drop targets.
      const dataTransfer = new DataTransfer();
      const selected = pdfTarget ? paths.filter(isPdf) : pluginTarget ? paths.slice(0, 1) : paths;
      for (const path of selected) {
        const bytes = await invoke<ArrayBuffer>('read_dropped_file', { id, path });
        dataTransfer.items.add(new File([bytes], fileName(path.replaceAll('\\', '/'))));
      }
      if (dataTransfer.files.length && currentModal === modal && dropTarget.isConnected) {
        dropTarget.dispatchEvent(new DragEvent('drop', {
          dataTransfer, bubbles: true, cancelable: true, clientX: point.x, clientY: point.y,
        }));
      }
    } finally {
      await invoke('loose_file', { request: { action: 'drop', id, open } });
      if (open) void looseFileViewer?.openQueuedFiles();
    }
  }

  function toggleHiddenFolder(path: string, note = false) {
    const wasHidden = hiddenFolders.has(path);
    const hidden = wasHidden ? treePreferences.hidden.filter((folder) => folder !== path) : [...treePreferences.hidden, path];
    setTreePreferences({ ...treePreferences, hidden });
    if (!showHiddenFolders) pruneSelection(visibleTree);
    notify(note ? (wasHidden ? t('Note shown') : t('Note hidden')) : (wasHidden ? t('Folder shown') : t('Folder hidden')));
  }

  function toggleShowHidden() {
    showHiddenFolders = !showHiddenFolders;
    if (!showHiddenFolders) pruneSelection(visibleTree);
  }

  function pruneSelection(entries: readonly VaultEntry[]) {
    if (!selectedFiles?.size) return;
    const available = new Set(entries.map(({ path }) => path));
    changeTreeSelection(new Set([...selectedFiles].filter((path) => available.has(path))));
  }

  function discardClosedPluginViews(pane: NotePane) {
    const closed = pane.closed.filter(({ path }) => !isManagedPluginTab(path));
    return closed.length === pane.closed.length ? pane : { ...pane, closed };
  }

  function setPane(index: number, next: NotePane) {
    panes = panes.map((current, position) => index === position ? discardClosedPluginViews(next) : current);
  }

  async function changePanes(next: NotePane[], focus: number | null = focusedPane,
    tree: PluginWorkspaceTree | null | undefined = next.length === panes.length ? trustedLayout : undefined, nextUI = paneUI) {
    if (model.busy) return false;
    uiError = '';
    const previous = panes;
    const previousUI = paneUI;
    const visible = next.map(({ active }) => active).filter((path) => path && isMarkdown(path));
    const leaving = [...model.documents.values()].filter((document) => !visible.includes(document.active));
    if (next.some(({ active, view }) => isMarkdown(active) && (view ?? layout.view) !== 'read')) void loadEditor().catch(() => {});
    const shown = await model.showNotes(visible, () => {
      if (leaving.some((document) => document.outsideVersion === null)) {
        const available = availableTabs();
        next = next.map((pane) => pruneTabs(pane, available));
      }
      nextUI = nextUI.map((ui, index) => {
        const old = previous[previousUI.indexOf(ui)];
        if (!old && next[index]) return new PaneUI(ui.id);
        if (old?.active !== next[index]?.active) ui.reset();
        return ui;
      });
      paneUI = nextUI;
      panes = next.map(discardClosedPluginViews);
      if (focus !== null) focusedPane = focus;
      trustedLayout = tree ?? undefined;
    });
    if (!shown) return false;
    await Promise.all(next.map(async ({ active }, index) => {
      const pending = next[index].tabs.find((tab) => tab.path === active)?.pendingLocation;
      if (!pending) return;
      setPane(index, { ...next[index], tabs: next[index].tabs.map((tab) =>
        tab.path === active ? { path: tab.path, pinned: tab.pinned } : tab) });
      await jumpToResultLocation(active, index, pending);
    }));
    return true;
  }

  async function activateTabs(next: NotePane, index = focusedPane, focus: number | null = index) {
    if (model.busy || !panes[index]) return false;
    if (next.active === panes[index].active) {
      setPane(index, next);
      if (focus !== null) focusedPane = focus;
      return true;
    }
    return changePanes(panes.map((current, position) => position === index ? next : current), focus);
  }

  async function openFileTab(path: string, index = focusedPane, next = panes, replacementScope: 'workspace' | 'pane' = 'workspace', focus: number | null = index) {
    if (model.busy || !next[index] || (path.startsWith(pluginTabPrefix) && !pluginViewTitle(path))) return false;
    if (desktopWindow && systemPdfViewer && isPdf(path) && model.vault) {
      try {
        await model.vault.openPdfAttachment(path);
        return true;
      } catch (failure) {
        notify(message(failure));
      }
    }
    if (isManagedPluginTab(path)) {
      const from = next.findIndex(({ tabs }) => tabs.some((tab) => tab.path === path));
      if (from >= 0 && from !== index) {
        const moved = transferTab(next[from], next[index], path);
        if (moved) return changePanes(next.map((pane, position) => position === from ? moved[0] : position === index ? moved[1] : pane), focus);
      }
    }
    const opened = openTabInPanes(next, index, path, false, replacementScope);
    if (!opened) {
      notify(t("Close a tab before opening another file. Up to {openTabLimit} tabs can be open.", { openTabLimit }));
      return false;
    }
    const noteView = writingDefaults.noteView;
    if (noteView && isMarkdown(path) && !next[index].tabs.some((tab) => tab.path === path)) {
      opened[index] = { ...opened[index], view: noteView };
    }
    if (opened.length === panes.length && opened.every((current, position) => position === index || current === panes[position])) {
      const ui = paneUI[index];
      const location = ui?.attachmentMatch?.location;
      if (panes[index]?.active === path && location?.kind === 'plugin' && trustedFileViewer(path, location.owner)?.searchOnly) {
        ui.attachmentMatch = undefined;
        ui.pluginDestination = undefined;
      }
      return activateTabs(opened[index], index, focus);
    }
    return changePanes(opened, focus);
  }

  async function openProjectDocument({ root, relative }: ProjectDocument) {
    const vault = model.vault;
    if (!vault || vault.root !== root) return false;
    const matchingEntry = () => model.entries.find(({ path, kind }) => kind !== 'folder' &&
      (path === relative || windowsDesktop && path.toLowerCase() === relative.toLowerCase()));
    let entry = matchingEntry();
    if (!entry) {
      await model.refreshTree();
      if (model.vault !== vault) return false;
      entry = matchingEntry();
    }
    if (!entry) return false;
    const { path } = entry;
    const existing = panes.findIndex(({ tabs }) => tabs.some((tab) => tab.path === path));
    // Project notes use .md. Keep the standalone Markdown preview for other Markdown
    // extensions unless the project already has the file open or supplies a viewer.
    if (entry.kind === 'attachment' && /\.markdown$/i.test(path) && existing < 0
      && !trustedFileViewer(path) && !attachmentPluginPanel(path)) return false;
    const index = pane.tabs.some((tab) => tab.path === path) || existing < 0 ? focusedPane : existing;
    if (!await openFileTab(path, index)) throw new Error(model.error || t('Could not open the file in the project.'));
    finishFilePicker();
    await tick();
    if (!currentModal) focusNotePane(index);
    return true;
  }

  async function reopenTab(index = focusedPane) {
    const current = panes[index];
    if (current.closed[0]) await openFileTab(current.closed[0].path, index);
  }

  async function goToTab(number: number) {
    const index = focusedPane;
    const path = pane.tabs[number - 1]?.path;
    if (!path || !(await openFileTab(path, index))) return;
    if (compact) drawer = undefined;
    await tick();
    if (!currentModal && focusedPane === index && activeItem === path) focusNotePane(index);
  }

  async function openTransferredWorkspace(token: string, project: boolean) {
    const expired = project ? t('The project window request expired.') : t('The tab transfer expired.');
    try {
      const request = readWindowTransfer(token);
      if (!request || ('kind' in request) !== project) throw new Error(expired);
      const { vault } = request;
      const tab = 'tab' in request ? request.tab : undefined;
      const target = 'kind' in request ? request.note : undefined;
      if (vault !== null) {
        await switchVault(undefined, target ? { projectNote: target } : tab?.path, vault);
        if (model.vault?.root !== vault || model.error) throw new Error(model.error || t('Could not open the project in the new window.'));
      }
      if (target && activePath) await openFileAtFragment(activePath, linkFragment(target));
      if ('tab' in request && (!model.entries.some(({ path, kind }) => path === request.tab.path && kind !== 'folder') ||
        !(await changePanes([notePane([request.tab], request.tab.path, request.view)], 0)))) {
        throw new Error(model.error || t('Could not open the tab in the new window.'));
      }
      await tick();
      if (!reportWindowTransfer(token, true)) throw new Error(expired);
      const url = new URL(location.href);
      url.hash = '';
      history.replaceState(null, '', url);
    } catch (error) {
      uiError = message(error);
      reportWindowTransfer(token, uiError);
      if (desktop) await getCurrentWindow().destroy();
      else window.close();
    }
  }

  async function openFileWindow(path: string, { view: requestedView, moveFromPane: from }: PluginWindowFileOptions = {},
    active = () => true) {
    if (path.startsWith(pluginTabPrefix) || model.busy || recordingPhase) return false;
    const current = from === undefined ? undefined : panes[from];
    const tab = from === undefined ? { path, pinned: false } : current?.tabs.find((tab) => tab.path === path);
    const mode = requestedView ?? current?.view ?? view;
    if (!tab || !noteViews.includes(mode)) return false;
    model.busy = model.managingFiles = true;
    try {
      if (!await model.flush() || !active()) return false;
      await launchDetachedNote({ tab, vault: vaultKey, view: mode }, desktop);
    } finally { model.busy = model.managingFiles = false; }
    return from === undefined || (active() && activateTabs(closeTab(panes[from], path), from));
  }

  async function detachNoteTab(path: string, index = focusedPane) {
    try {
      await openFileWindow(path, { view: panes[index]?.view ?? layout.view, moveFromPane: index });
    } catch (error) {
      uiError = t("Could not move the tab. {reason}", { reason: message(error) });
    }
  }

  function notePaneElement(index = focusedPane) {
    return notePanes?.children[index] as HTMLElement | undefined;
  }

  function trackNotePaneFocus(event: Event, index: number) {
    if (!model.busy && !(event.target instanceof Element && event.target.closest('.note-pane-close'))) focusedPane = index;
  }

  $effect(() => {
    if (!readingFind) return;
    const current = panes[paneUI.indexOf(readingFind.ui)];
    if (!current || current.active !== readingFind.path || (!readingFind.ui.blockFocus && (current.view ?? layout.view) !== 'read')) readingFind = undefined;
  });

  function findInActiveNote() {
    if (!note || model.busy) return false;
    if (view !== 'read' && !currentUI.blockFocus) return activeEditor?.findInNote() ?? false;
    const field = notePaneElement()?.querySelector<HTMLInputElement>('.reading-find input:not([hidden] *)');
    if (field) field.focus();
    else readingFind = { ui: currentUI, path: activePath };
    return true;
  }

  function closeReadingFind(index: number) {
    readingFind = undefined;
    const findButton = document.getElementById('find-in-note-button');
    if (findButton && index === focusedPane) findButton.focus({ preventScroll: true });
    else focusNotePane(index, true);
  }

  function readingFocused() {
    return Boolean(notePaneElement()?.querySelector('.reading-pane')?.contains(document.activeElement));
  }

  function focusNotePane(index: number, reading = false) {
    if (!panes[index]) return;
    const element = notePaneElement(index);
    const preview = element?.querySelector<HTMLElement>('.reading-pane:not([hidden] *)');
    if (paneUI[index].blockFocus && preview) { preview.focus({ preventScroll: true }); return; }
    if (reading && preview) preview.focus({ preventScroll: true });
    else if (paneUI[index].editor) paneUI[index].editor?.focus();
    else {
      const tabs = document.getElementById(paneUI[index].id + '-tabs');
      (preview ?? tabs?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?? element?.querySelector<HTMLElement>(':is(.empty-state, .project-picker-start) button:not(:disabled)') ?? element)?.focus({ preventScroll: true });
    }
  }

  async function focusWorkspacePane(index: number, reading = false) {
    if (!panes[index] || model.busy) return false;
    const target = paneUI[index];
    focusedPane = index;
    if (compact) drawer = undefined;
    await tick();
    if (!currentModal && focusedPane === index && panes[index] && paneUI[index] === target) focusNotePane(index, reading);
    return true;
  }

  function focusOtherPane() {
    if (panes.length > 1) return focusWorkspacePane(nextPaneIndex(focusedPane));
    if (view === 'split' && note) return focusWorkspacePane(focusedPane, !readingFocused());
    return false;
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

  function mergedPanes(primary: NotePane, others: NotePane[]) {
    const combined = new Map(primary.tabs.map((tab) => [tab.path, tab]));
    for (const other of others) for (const tab of other.tabs) {
      const current = combined.get(tab.path);
      combined.set(tab.path, current ? { ...current, pinned: current.pinned || tab.pinned,
        pendingLocation: current.pendingLocation ?? tab.pendingLocation } : tab);
    }
    const tabs = [...combined.values()];
    const closed = new Map([primary, ...others].flatMap(({ closed }) => closed.map((tab) => [tab.path, tab])));
    return { ...primary, tabs: [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)],
      recent: [...new Set([primary, ...others].flatMap(({ recent }) => recent))],
      closed: [...closed.values()].filter((tab) => !combined.has(tab.path)) };
  }

  async function changeTrustedLayout(tree: PluginWorkspaceTree | null, active: () => boolean) {
    if (!active() || model.busy) return false;
    const nextTree = tree === null ? undefined : structuredClone(tree);
    const count = nextTree ? pluginLayoutGrid(nextTree).areas.length : Math.min(panes.length, 2);
    const next = Array.from({ length: count }, (_, index) => panes[index] ?? notePane([], '', view));
    if (count < panes.length) next[0] = mergedPanes(next[0], panes.slice(count));
    return changePanes(next, Math.min(focusedPane, count - 1), nextTree ?? null);
  }

  function getTrustedLayout(): PluginWorkspaceTree {
    return structuredClone(trustedLayout ?? (panes.length === 1 ? { pane: 0 } : {
      direction: notePanesStacked ? 'vertical' : 'horizontal', first: { pane: 0 }, second: { pane: 1 },
    }));
  }

  function trustedPaneState(): PluginPaneState {
    return { tree: getTrustedLayout(), focusedPane, paneIds: panes.map((_, index) => paneUI[index].workspaceId), panes: panes.map((pane) => ({
      active: pane.active || null, view: pane.view ?? layout.view,
      tabs: pane.tabs.map(({ path, pinned }) => ({ path, pinned })),
    })) };
  }

  async function focusTrustedPane(index: number, active: () => boolean) {
    if (!active() || model.busy || !Number.isInteger(index) || !panes[index]) return false;
    focusedPane = index;
    await tick();
    if (active() && !currentModal && panes[index] && focusedPane === index) focusNotePane(index);
    return true;
  }

  async function splitTrustedPane(index: number, direction: 'horizontal' | 'vertical', ratio: number | undefined, active: () => boolean) {
    if (!active() || !Number.isInteger(index) || !panes[index] || model.busy || panes.length >= pluginPaneLimit) return null;
    const added = panes.length;
    const tree = splitPluginPane(getTrustedLayout(), index, added, direction, ratio);
    pluginLayoutGrid(tree);
    if (!await changePanes([...panes, notePane([], '', panes[index].view ?? layout.view)], added, tree)) return null;
    await focusTrustedPane(added, active);
    return added;
  }

  async function closeTrustedPane(index: number) {
    if (!Number.isInteger(index) || !panes[index] || model.busy || panes.length < 2) return false;
    const tree = removePluginPane(getTrustedLayout(), index);
    const neighbor = index === 0 ? 1 : index - 1;
    const focus = focusedPane === index ? neighbor : focusedPane;
    const merged = mergedPanes(panes[neighbor], [panes[index]]);
    const selected = (focusedPane === index ? panes[index].active : merged.active) || merged.active || panes[index].active;
    const next = panes.map((pane, position) => position === neighbor ? (selected ? openTab(merged, selected) : merged) : pane);
    const nextUI = [...paneUI.filter((_, position) => position !== index), paneUI[index]];
    return changePanes(next.filter((_, position) => position !== index), focus > index ? focus - 1 : focus, tree, nextUI);
  }

  async function closeNotePane(index: number) {
    if (await closeTrustedPane(index)) await focusWorkspacePane(focusedPane);
  }

  function setPluginPaneView(index: number, mode: NoteView) {
    if (!panes[index] || model.busy || !noteViews.includes(mode)) return false;
    if (mode !== 'read' && isMarkdown(panes[index].active)) void loadEditor().catch(() => {});
    setPane(index, { ...panes[index], view: mode });
    return true;
  }

  async function movePluginTab(path: string, from: number, to: number) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || !panes[from] || !panes[to] || from === to || model.busy) return false;
    const moved = transferTab(panes[from], panes[to], path);
    if (!moved) return false;
    return changePanes(panes.map((pane, index) => index === from ? moved[0] : index === to ? moved[1] : pane), to);
  }

  async function closePluginTab(path: string, index: number) {
    const current = panes[index];
    if (model.busy || !current?.tabs.some((tab) => tab.path === path)) return false;
    const next = closeTab(current, path);
    if (next.active === current.active) {
      setPane(index, next);
      return true;
    }
    return changePanes(panes.map((pane, position) => position === index ? next : pane), focusedPane);
  }

  async function deleteTrustedFile(vault: NonNullable<typeof model.vault>, owner: string, path: string, recursive: boolean, active: () => boolean) {
    const entry = model.entries.find((item) => item.path === path);
    if (!entry || !active() || model.busy) return false;
    const before = await vault.pluginFileInfo(path, entry.kind, active);
    const name = community.plugins.find((plugin) => plugin.manifest.id === owner)?.manifest.name ?? owner;
    const values = { name, path, project: vault.name };
    if (!await confirm(entry.kind === 'folder' && recursive
      ? t('{name} wants to permanently delete “{path}” and everything inside it from “{project}”. This skips Lode Trash.', values)
      : t('{name} wants to permanently delete “{path}” from “{project}”. This skips Lode Trash.', values),
      { title: t('Permanently delete project item'), kind: 'warning', okLabel: t('Delete permanently'), cancelLabel: t('Cancel') }) || !active()) return false;
    const after = await vault.pluginFileInfo(path, entry.kind, active);
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(t('The project item changed. Review it before deleting.'));
    await model.deletePluginPath(vault, path, entry.kind, entry.kind === 'folder' && recursive, active);
    await reconcileTabs();
    return true;
  }

  async function toggleNoteSplit() {
    if (panes.length > 1) await setNotePaneLayout('single');
    else await splitNotePanes();
  }

  async function splitNotePanes(direction = layout.noteSplitDirection) {
    await setNotePaneLayout(direction, true);
  }

  async function setNotePaneLayout(preset: PaneLayout | 'auto', focusNew = false) {
    if (model.busy) return;
    const count = preset === 'single' ? 1 : preset === 'grid' ? 4 : 2;
    const kept = panes.slice(0, count).map((_, index) => index);
    if (focusedPane >= count) kept[count - 1] = focusedPane;
    const focusNewPane = focusNew && panes.length === 1 && count > 1;
    const focus = focusNewPane ? 1 : kept.indexOf(focusedPane);
    const others = panes.filter((_, index) => !kept.includes(index));
    const next = kept.map((index) => panes[index]);
    if (others.length) {
      const merged = mergedPanes(next[focus], others);
      const active = merged.active || others.find((pane) => pane.active)?.active || merged.tabs[0]?.path;
      next[focus] = active ? openTab(merged, active) : merged;
    }
    if (next.length === 1 && count > 1) next[0] = { ...next[0], view };
    while (next.length < count) next.push(notePane([], '', view));
    const nextUI = [...kept.map((index) => paneUI[index]), ...paneUI.filter((_, index) => !kept.includes(index))];
    const tree = preset === 'grid' ? fourPaneTree : null;
    if (!(await changePanes(next, focus, tree, nextUI))) return;
    if (preset === 'columns' || preset === 'rows' || preset === 'auto') {
      if (layout.noteSplitDirection !== preset) applyLayout({ ...layout, noteSplitDirection: preset });
    }
    if (count > 1) leaveFocusMode();
    if (focusNewPane) await focusWorkspacePane(focus);
  }

  function nextPaneIndex(origin: number) {
    return panes.length > 1 ? (origin + 1) % panes.length : 1;
  }

  async function openInOtherPane(path: string, origin = focusedPane) {
    const index = nextPaneIndex(origin);
    const next = panes.map((current, position) => position === index ? current : { ...current, view: current.view ?? layout.view });
    if (next.length === 1) next.push(notePane([], '', view));
    const opened = await openFileTab(path, index, next);
    if (opened && compact) drawer = undefined;
    return opened;
  }

  async function moveNoteTab(path = activeItem, from = focusedPane, to = nextPaneIndex(from)) {
    if (model.busy || !panes[from]) return;
    if (panes[to]) {
      if (await movePluginTab(path, from, to)) await focusWorkspacePane(to);
      return;
    }
    if (panes.length !== 1 || to !== 1) return;
    const moved = transferTab(panes[from], notePane([], '', view), path);
    if (!moved) return;
    if (await changePanes(moved, to)) await focusWorkspacePane(to);
  }

  function paneDestinations(from: number, run: (target: number) => Promise<boolean | void>): ContextAction[] {
    return panes.flatMap(({ active }, target) => {
      if (target === from) return [];
      const title = active ? pluginViewTitle(active) ?? (isMarkdown(active) ? noteTitle(active) : fileName(active)) : t('Empty');
      return [{ label: t('Pane {number} · {title}', { number: target + 1, title }), run: () => run(target) }];
    });
  }

  function moveTabFromMenu(trigger: HTMLButtonElement, path: string, from: number) {
    if (panes.length < 3) return moveNoteTab(path, from);
    toggleButtonMenu(trigger, t('Move tab to pane'), [paneDestinations(from, (target) => moveNoteTab(path, from, target))]);
  }

  function swapNotePanes() {
    if (model.busy || panes.length !== 2) return;
    panes = [panes[1], panes[0]];
    paneUI = [paneUI[1], paneUI[0], ...paneUI.slice(2)];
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
    const visibleDrawer = focusMode ? focusMode.drawer : drawer;
    function savedDock(panel: Panel) {
      const dock = layout.panels[panel];
      return compact && !(dock.visible && dock.autoHide) ? { ...dock, visible: visibleDrawer === panel } : dock;
    }
    const workspace: SavedWorkspace = {
      name, vault: vaultKey, focused: focusedPane, paneTree: trustedLayout,
      panes: panes.map(({ tabs, active, view, sidebars }) => ({
        tabs: tabs.filter(({ path }) => !path.startsWith(pluginTabPrefix) || communityTabs.get(path)?.persistent),
        active: active.startsWith(pluginTabPrefix) && !communityTabs.get(active)?.persistent ? '' : active, view: view ?? layout.view, sidebars,
      })),
      layout: {
        ...layout,
        panels: {
          explorer: savedDock('explorer'),
          details: savedDock('details'),
        },
      },
    };
    const updated = existing ? savedWorkspaces.map((saved) => saved === existing ? workspace : saved) : [...savedWorkspaces, workspace];
    try {
      writeSavedWorkspaces(updated);
      savedWorkspaces = updated;
      activeWorkspace = workspace;
      closeModal();
      notify(existing ? t('Workspace updated') : t('Workspace saved'));
    } catch (error) { modalError = t("Could not save the workspace. {reason}", { reason: message(error) }); }
  }

  function requestWorkspaceDeletion(workspace: SavedWorkspace) {
    if (workspace.vault !== vaultKey || model.busy || !workspaceDeleteDialog || workspaceDeleteDialog.open) return;
    modalError = '';
    workspaceToDelete = workspace;
    workspaceDeleteDialog.showModal();
    cancelWorkspaceDelete?.focus({ preventScroll: true });
  }

  function deleteWorkspace() {
    const workspace = workspaceToDelete;
    workspaceDeleteDialog?.close();
    if (!workspace || workspace.vault !== vaultKey || model.busy || !savedWorkspaces.includes(workspace)) return;
    try {
      const updated = savedWorkspaces.filter((saved) => saved !== workspace);
      writeSavedWorkspaces(updated);
      savedWorkspaces = updated;
      if (workspace.name === activeWorkspace?.name && workspace.vault === activeWorkspace.vault) activeWorkspace = undefined;
      field?.focus({ preventScroll: true });
      notify(t('Workspace deleted'));
    } catch (error) { modalError = t("Could not delete the workspace. {reason}", { reason: message(error) }); }
  }

  function workspaceContextMenu(event: MouseEvent, workspace: SavedWorkspace) {
    if (model.busy) return;
    openContextMenu(event, [[
      { label: t('Open workspace'), run: () => loadWorkspace(workspace) },
      { label: t('Delete workspace…'), run: () => requestWorkspaceDeletion(workspace) },
    ]]);
  }

  async function loadWorkspace(workspace: SavedWorkspace) {
    if (workspace.vault !== vaultKey || model.busy) return;
    const fromDialog = currentModal === 'workspaces';
    const available = new Set([...model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path),
      ...[...communityTabs].filter(([, session]) => session.persistent).map(([path]) => path)]);
    const { panes, missing } = restoreWorkspace(workspace, available);
    if (!(await changePanes(panes, workspace.focused, workspace.paneTree ?? null))) {
      const error = model.error || t('Save or recover your edits before opening a workspace.');
      if (fromDialog && currentModal === 'workspaces') modalError = error;
      else uiError = error;
      return;
    }
    activeWorkspace = workspace;
    temporaryDetailsTab = undefined;
    const { layout: savedLayout } = workspace;
    if (savedLayout) {
      leaveFocusMode();
      localGraphOpen = false;
      const visible = (['explorer', 'details'] as const).filter((id) => savedLayout.panels[id].visible && !savedLayout.panels[id].autoHide);
      drawer = compact && visible.length === 1 ? visible[0] : undefined;
      applyLayout({ ...savedLayout, panelButtons: layout.panelButtons });
    } else if (layout.hiddenDetailsTabs.length) applyLayout({ ...layout, hiddenDetailsTabs: [] });
    if (fromDialog && currentModal === 'workspaces') closeModal();
    notify(!missing ? t('Workspace opened') : missing === 1 ? t('Workspace opened · 1 file unavailable') : t('Workspace opened · {count} files unavailable', { count: missing }));
  }

  async function openPaletteWorkspace(workspace: SavedWorkspace) {
    const { vault: root } = workspace;
    if (model.busy || !savedWorkspaces.includes(workspace)) return;
    if (root !== vaultKey) {
      if (!root || !desktop || recordingPhase) return;
      if (mobileApp) await manageMobileProject('open', new DesktopVault(root).name);
      else await switchVault(root);
    }
    if (vaultKey === root) await loadWorkspace(workspace);
  }

  async function selectFromTree(entry: VaultEntry) {
    await select(entry);
    if (compact && !model.error && !note?.saveError) drawer = undefined;
  }

  const noteLinkListeners = new Set<(from: string, to: string) => void>();

  async function navigate(link: VaultLink, index = focusedPane) {
    if (!link.wiki && pluginProtocolUrl(link.target)) {
      if (!await trustedPlugins.dispatchProtocol(link.target)) notify(t('No enabled plugin handles this link.'));
      return;
    }
    if (link.tag) {
      if (link.tagPage) await openTagPage(link.target, index, link.tagPage === 'other');
      else showTag(link.target);
      return;
    }
    const folder = folderLinkTarget(link);
    if (folder !== undefined) {
      const entry = model.entries.find(item => item.kind === 'folder' && item.path === folder);
      if (!entry) { notify(t("File not found: {path}", { path: folder })); return; }
      revealInFiles(entry.path, 'folder');
      showFolderPreview(entry.path);
      return;
    }
    const projectLink = projectLinkTarget(link);
    if (projectLink) return openLinkedProject(projectLink, index);
    if (!link.wiki && externalUrl(link.target)) {
      try {
        if (desktop) await openUrl(link.target);
        else window.open(link.target, '_blank', 'noopener,noreferrer');
      } catch (error) { uiError = message(error); }
      return;
    }
    const from = link.from ?? panes[index].active;
    let path = model.resolver.resolve(from, link);
    if (link.wiki && link.target.startsWith('#^')) {
      const id = linkFragment(link.target).slice(1);
      const matches = model.namedBlocks.filter(block => block.id === id);
      if (!matches.some(block => block.path === from)) {
        if (matches.length > 1 || model.indexing || model.indexMisses) return openPalette('project-blocks', id);
        if (matches.length === 1) path = matches[0].path;
      }
    }
    if (!path) {
      if (await openSyncedAttachment(from, link, index)) return;
      const missing = link.wiki && model.missingWikiNote(from, link.target);
      if (missing) {
        linkedNotePath = missing;
        focusedPane = index;
        await showModal('linked-note');
      } else notify(t("File not found: {path}", { path: link.target }));
      return;
    }
    const vault = model.vault;
    if (await openFileAtFragment(path, linkFragment(link.target), index) && model.vault === vault
      && from && from !== path && isMarkdown(from) && isMarkdown(path)) {
      for (const listen of noteLinkListeners) listen(from, path);
    }
  }

  async function openSyncedAttachment(from: string | undefined, link: VaultLink, index: number) {
    const vault = model.vault;
    if (!desktopWindow || !syncBeta || !vault || !from) return false;
    const root = vault.root;
    const attachments = await invoke<{ path: string; itemId: string; revision: string }[]>('lode_sync_project', {
      action: { type: 'list_attachments', root },
    }).catch(() => []);
    if (model.vault !== vault) return true;
    const path = new LinkResolver(attachments.map((entry) => entry.path)).resolve(from, link);
    const matches = attachments.filter((entry) => entry.path === path);
    if (matches.length !== 1) return false;
    const { itemId, revision } = matches[0];
    try {
      const downloaded = await invoke<{ path: string }>('lode_sync_project', { action: { type: 'download_attachment', root, itemId, revision } });
      if (model.vault === vault) {
        await model.refreshTree();
        if (model.vault === vault) await openFileAtFragment(downloaded.path, linkFragment(link.target), index);
      }
    } catch (error) { if (model.vault === vault) notify(message(error)); }
    return true;
  }

  async function openLinkedProject({ project, note: target }: NonNullable<ReturnType<typeof projectLinkTarget>>, index: number) {
    if (!desktopWindow) { notify(t('Project links are available in Lode Desktop.')); return; }
    if (model.busy) return;
    uiError = '';
    try {
      const root = resolveLinkedProject(project, linkableProjects, loadProjectLinkAliases());
      if (root === vaultKey) {
        await openFileAtFragment(resolveLinkedProjectNote(model.entries, target), linkFragment(target), index);
        return;
      }
      model.busy = model.managingFiles = true;
      try {
        const vault = await model.selectProjectFolder(root, { title: t("Confirm folder for “{project}”", { project }) });
        if (!vault) return;
        if (vault.root !== root) throw new Error(t("Choose the registered folder for “{project}”.", { project }));
        await launchProjectWindow(root, target);
      } finally { model.busy = model.managingFiles = false; }
    } catch (error) { uiError = message(error); }
  }

  async function openFileAtFragment(path: string, fragment: string, index = focusedPane) {
    if (!(await openFileTab(path, index)) || panes[index]?.active !== path) return;
    paneUI[index].blockFocus = undefined;
    if (trustedFileViewer(path)) {
      paneUI[index].pluginDestination = fragment ? { locator: fragment } : undefined;
      if (compact) drawer = undefined;
      return;
    }
    if (isPdf(path)) {
      paneUI[index].attachmentMatch = undefined;
      paneUI[index].pdfLink = pdfDestination(fragment) ?? { page: 1 };
      if (compact) drawer = undefined;
      return;
    }
    if (mediaKind(path)) {
      paneUI[index].attachmentMatch = undefined;
      paneUI[index].mediaTime = mediaTimeDestination(fragment);
      if (compact) drawer = undefined;
      return;
    }
    if (isBase(path)) {
      paneUI[index].baseView = { name: fragment };
      return;
    }
    if (activePath === path && fragment && note) {
      const jump = noteFragment(note.draft, fragment);
      if (jump) {
        currentUI.heading = jump;
        currentUI.cursor = jump.from;
      } else if (!fragment.startsWith('^')) currentUI.heading = { text: fragment, from: 0 };
      else notify(t("Block not found: {id}", { id: fragment.slice(1) }));
    }
    return true;
  }

  function jumpTo(section: Section, index: number, ui = currentUI) {
    ui.blockFocus = undefined;
    ui.heading = { from: section.from, index };
    ui.cursor = section.from;
  }

  async function jumpToResultLocation(path: string, index: number, location?: ResultLocation) {
    if (!location) return;
    const document = model.documents.get(path);
    if (!document) return;
    let jump: HeadingJump | undefined;
    if (location.kind === 'block') jump = noteFragment(document.draft, `^${location.id}`);
    else if (location.kind === 'symbol') {
      const { locateOccurrence } = await import('./lib/note-links');
      const target = panes[index];
      if (model.documents.get(path) !== document || target?.active !== path) return;
      jump = locateOccurrence(document.draft, location);
      if (!jump) { notify(t('The symbol changed. Search the note again.')); return; }
      if ((target.view ?? layout.view) === 'read') {
        void loadEditor().catch(() => {});
        setPane(index, { ...target, view: 'source' });
      }
    } else {
      const headings = noteOutline(document.draft);
      const position = headings.findIndex(({ id }) => id === location.id);
      if (position >= 0) jump = { from: headings[position].from, index: position };
    }
    if (!jump) { notify(location.kind === 'block' ? t('Block is missing') : t('Heading is missing')); return; }
    paneUI[index].blockFocus = undefined;
    paneUI[index].heading = jump;
    paneUI[index].cursor = jump.from;
  }

  function jumpFromDocumentOutline(section: Section, index: number, document = note, ui = currentUI) {
    if (document?.hasPendingSnapshot) {
      const outline = currentOutline(document);
      const currentIndex = outline.findIndex(({ id }) => id === section.id);
      if (currentIndex < 0) return;
      jumpTo(outline[currentIndex], currentIndex, ui);
    } else jumpTo(section, index, ui);
  }

  function jumpFromOutline(section: Section, index: number) {
    jumpFromDocumentOutline(section, index);
    if (compact) drawer = undefined;
  }

  function jumpToFootnote(range: { from: number; to: number }) {
    if (model.busy || !note) return;
    currentUI.blockFocus = undefined;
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
    if (!jump) { notify(t('Link changed. Refresh links to find it again.')); return; }
    paneUI[index].blockFocus = undefined;
    const target = panes[index];
    if ((target.view ?? layout.view) === 'read') setPane(index, { ...target, view: 'source' });
    paneUI[index].heading = jump;
    paneUI[index].cursor = jump.from;
    if (compact) drawer = undefined;
  }

  async function openSearchResult(path: string, match?: SearchMatch, index = focusedPane) {
    const vault = model.vault;
    if (!model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) return;
    if (match?.location?.kind === 'transcript' && !match.location.web) {
      const { transcriptMedia } = await import('./lib/search-transcripts');
      if (vault !== model.vault) return;
      path = transcriptMedia(path, model.entries.filter(({ kind }) => kind === 'attachment').map(({ path }) => path)) ?? path;
    }
    if (!(await openFileTab(path, index)) || vault !== model.vault || panes[index]?.active !== path) return;
    if (compact) drawer = undefined;
    const note = model.documents.get(path);
    if (!note) {
      const location = match?.location;
      paneUI[index].pluginDestination = location?.kind === 'plugin' && trustedFileViewer(path, location.owner)
        ? { locator: location.locator, from: location.from, to: location.to } : undefined;
      paneUI[index].attachmentMatch = match?.location ? { ...match } : undefined;
      paneUI[index].pdfLink = undefined;
      paneUI[index].mediaTime = undefined;
      return;
    }
    if (!match) return;
    const { locateSearchMatch } = await import('./lib/vault-search');
    if (model.vault !== vault || panes[index]?.active !== path) return;
    const source = note.draft;
    const jump = locateSearchMatch(source, match);
    if (!jump) { notify(t('Match changed. Search again.')); return; }
    if (match.location?.kind === 'transcript' && match.location.web) {
      const { clippedCaptionAt } = await import('./lib/search-transcripts');
      if (model.vault !== vault || panes[index]?.active !== path || source !== note.draft) return;
      const lineStart = Math.max(source.lastIndexOf('\n', jump.from - 1), source.lastIndexOf('\r', jump.from - 1)) + 1;
      const caption = clippedCaptionAt(source, lineStart, jump.from, jump.to);
      if (caption) return navigate({ target: caption.url, wiki: false }, index);
    }
    paneUI[index].blockFocus = undefined;
    const target = panes[index];
    if ((target.view ?? layout.view) === 'read') setPane(index, { ...target, view: 'source' });
    paneUI[index].heading = jump;
    paneUI[index].cursor = jump.from;
  }

  function reorderSection(source: Section, target: Section, side: 'before' | 'after') {
    if (model.busy || attachment) return;
    const outline = currentOutline();
    const from = outline.find(({ id }) => id === source.id);
    const to = outline.find(({ id }) => id === target.id);
    if (!from || !to) return;
    const change = moveSection(draft, outline, from, to, side);
    if (!change) return;
    const reordered = noteOutline(draft.slice(0, change.from) + change.insert + draft.slice(change.to));
    const index = reordered.findIndex((section) => section.from === change.anchor);
    if (reordered.length !== outline.length || reordered[index]?.title !== from.title) {
      notify(t('That move would change the note’s heading structure'));
      return;
    }
    if (!activeEditor?.applySourceChange(change, draft)) return;
    jumpTo(reordered[index], index);
    notify(t('Section moved'));
  }

  function headingEditCommands(editorReason: string | undefined): PaletteEntry[] {
    const section = sections[currentHeading];
    const reason = editorReason ?? (!section ? t('Place the cursor in a heading section.') : undefined);
    const siblings = section ? sections.filter(({ parent, level }) => parent === section.parent && level === section.level) : [];
    const index = section ? siblings.indexOf(section) : -1;
    const deepest = section && sections.slice(currentHeading).find(({ from, level }) => from < section.to && level === 6);
    return [
      ...([-1, 1] as const).map((shift): PaletteEntry => ({
        id: shift === -1 ? 'heading-section-promote' : 'heading-section-demote',
        title: shift === -1 ? t('Promote heading section') : t('Demote heading section'),
        detail: t('Heading sections'), icon: ListTree, editorOnly: true,
        keywords: 'outline subtree heading level indent outdent',
        unavailable: reason ?? (shift === -1 && section?.level === 1 ? t('This section starts at heading level 1.')
          : shift === 1 && deepest ? t('This section contains a level 6 heading.') : undefined),
        run: () => {
          if (!section || model.busy || view === 'read') return;
          const current = currentOutline().find(({ id }) => id === section.id);
          if (!current) return;
          const change = shiftSectionHeadingLevels(draft, current, shift);
          if (!change) { notify(t('Could not change the heading levels without altering the heading text.')); return; }
          if (activeEditor?.applySourceChange(change, draft)) activeEditor.focus();
        },
      })),
      ...([-1, 1] as const).map((direction): PaletteEntry => {
        const target = siblings[index + direction];
        const up = direction === -1;
        return { id: up ? 'heading-section-up' : 'heading-section-down', title: up ? t('Move heading section up') : t('Move heading section down'),
          detail: t('Heading sections'), icon: ListTree, editorOnly: true, keywords: 'reorder outline subtree sibling',
          unavailable: reason ?? (!target ? up ? t('There is no previous sibling heading at this level.') : t('There is no next sibling heading at this level.') : undefined),
          run: () => { if (section && target && view !== 'read') { reorderSection(section, target, up ? 'before' : 'after'); activeEditor?.focus(); } },
        };
      }),
    ];
  }

  function runTaskCommand(action: Parameters<Editor['editTask']>[0]) {
    const status = activeEditor?.editTask(action);
    if (typeof status === 'object') return notify(status.label);
    if (status) notify(action === 'convert' ? t('List item converted to task')
      : status === 'doing' ? t('Task marked In progress') : status === 'done' ? t('Task marked Done') : t('Task marked To do'));
  }

  function openExtraction(range?: NoteRange, title = '') {
    if (!model.vault || model.busy || !activePath) return;
    if (!range || !draft.slice(range.from, range.to).trim()) {
      notify(t('Select some Markdown to extract'));
      return;
    }
    extraction = { path: activePath, text: draft, range };
    extractionFolder = parentPath(activePath);
    const shown = showModal('extract-note');
    newTitle = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 170).trim();
    return shown;
  }

  async function extractListNotes(range = activeEditor?.selectedRange()) {
    if (!model.vault || model.busy || !activePath || !range) return;
    if (!selectedNoteListItems(draft, range)) return notify(t('Select complete items from one Markdown list.'));
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      const count = await model.extractListNotes(activePath, draft, range);
      notify(count === 1 ? t('Created 1 linked note') : t('Created {count} linked notes', { count }));
    } catch (error) { uiError = message(error); }
    finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  function chooseProjectNote(title: string, choose: (path: string) => void | Promise<void>, origin?: string) {
    paletteNoteResults = { title, empty: origin ? t('No other notes in this project.') : t('No notes in this project.'), entries: model.notes
      .filter(({ path }) => path !== origin).flatMap(({ path }) => {
        const entry = paletteFiles.get(path);
        return entry ? [{ ...entry, file: undefined, searchPath: path, detail: path, run: () => choose(path) }] : [];
      }) };
    return openPalette('note-results');
  }

  function openNoteAudit(kind: NoteAudit, title: string, empty: string) {
    const { paths, skipped } = model.auditNotes(kind);
    const entries = paths.flatMap((path) => {
      const entry = paletteFiles.get(path);
      return entry ? [entry] : [];
    });
    paletteNoteResults = { title, empty, entries, notice: skipped ? t('The project index skipped unreadable paths. Results may be incomplete.') : undefined };
    return openPalette('note-results');
  }

  function openPropertyCopy() {
    const target = note;
    const vault = model.vault;
    if (!target) return;
    const origin = target.active;
    const pane = focusedPane;
    return chooseProjectNote(t('Choose a note to copy properties from'), async (path) => {
      if (vault !== model.vault || !model.notes.some((entry) => entry.path === path)) throw new Error(t('The source note is unavailable.'));
      const source = await model.previewNote(path, vault);
      if (source === undefined) throw new Error(t('The source note is unavailable.'));
      if (model.busy || vault !== model.vault || note !== target || target.active !== origin || focusedPane !== pane) {
        throw new Error(t('The active note changed. Run Copy properties from another note again.'));
      }
      const result = copyNoteProperties(source, target.draft);
      if (result.count) target.change(result.source);
      notify(!result.count ? t('No missing properties to copy.') : result.count === 1 ? t('Copied 1 property from {path}', { path }) : t('Copied {count} properties from {path}', { count: result.count, path }));
    }, origin);
  }

  function applyNoteFrontmatter(document: NoteDocument, source: string, next: string, anchor?: number) {
    const editor = paneUI.find((ui, index) => ui.editor && panes[index]?.active === document.active)?.editor;
    if (!editor) return document.change(next);
    const to = frontmatter(source)?.end ?? 0;
    const insert = next.slice(0, next.length - source.length + to);
    if (!editor.applySourceEdits([{ from: 0, to, insert }], source, anchor)) throw new Error(t('Finish editing the note and try again.'));
  }

  function openAddYaml(index = focusedPane) {
    const path = panes[index]?.active;
    const document = path && model.documents.get(path);
    if (!document || model.busy || document.outsideVersion !== undefined) return;
    focusedPane = index;
    yamlTarget = { document, path, source: document.draft };
    return showModal('add-yaml');
  }

  function insertNoteYaml(next: string) {
    const target = yamlTarget;
    if (!target || model.busy || note !== target.document || activePath !== target.path ||
      target.document.outsideVersion !== undefined || target.document.draft !== target.source) {
      throw new Error(t('The note changed. Reopen Add YAML to use the current draft.'));
    }
    applyNoteFrontmatter(target.document, target.source, next, target.source ? undefined : next.length);
    closeModal();
    void tick().then(() => { if (!currentModal && note === target.document) activeEditor?.focus(); });
  }

  function submitNoteMetadata(event: SubmitEvent, kind: 'alias' | 'tag') {
    event.preventDefault();
    if (!note || model.busy) return;
    modalError = '';
    try {
      const next = addNoteMetadata(note.draft, kind, newTitle);
      if (next !== note.draft) note.change(next);
      closeModal();
    } catch (error) { modalError = message(error); }
  }

  function openSelectionTransfer(mode: 'copy' | 'move', placement?: MergePlacement) {
    const target = captureNoteInsertion();
    if (!target || !target.note.slice(target.selection.from, target.selection.to).trim()) return;
    return chooseProjectNote(t('Choose a destination note'), (destination) => {
      selectionTransfer = { target, destination, mode, placement };
      selectionPlacement = placement ?? 'append';
      selectionLeaveLink = true;
      return showModal('transfer-note-selection');
    }, target.path);
  }

  async function submitSelectionTransfer(event: SubmitEvent) {
    event.preventDefault();
    if (!selectionTransfer || model.busy) return;
    const { target, destination, mode } = selectionTransfer;
    modalError = '';
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      if (!canApplyNoteInsertion(target) || target.note !== draft) throw new Error(t('The active note changed. Select the text again.'));
      if (mode === 'move') await model.moveNoteSelection(target.path, target.note, target.selection, destination, selectionLeaveLink);
      else await model.copyNoteSelection(target.path, target.note, target.selection, destination, selectionPlacement);
    } catch (error) {
      modalError = message(error);
      return;
    } finally {
      if (mode === 'move') panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
    closeModal();
    await tick();
    activeEditor?.focus();
    notify(mode === 'move' ? t('Moved selection to {destination}', { destination }) : t('Copied selection to {destination}', { destination }));
  }

  function extractSection(section?: Section) {
    const current = section && currentOutline().find(({ id }) => id === section.id);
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
      notify(t('Extracted text to a new note'));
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
      const destination = await model.mergeNotes(preview, (paths) => {
        panes = panes.map((current) => retargetTabs(current, paths));
      });
      pruneSelection(visibleTree);
      closeModal();
      await select({ path: destination, kind: 'note' });
      notify(t('Notes merged. Use Undo last project change to revert.'));
    } catch (error) {
      mergePreview = undefined;
      modalError = message(error);
    } finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  async function undoVaultChange(redo = false) {
    uiError = '';
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      const title = await model.undoVaultChange(redo, undefined, undefined, undefined, retargetVaultPaths);
      await reconcileTabs();
      notify(title
        ? redo ? t('Project change redone · {title}', { title }) : t('Project change undone · {title}', { title })
        : redo ? t('No project change to redo') : t('No project change to undo'));
    } catch (error) {
      await reconcileTabs();
      uiError = message(error);
    } finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  async function maintenanceApplied(change: VaultChange) {
    const edited = new Set(change.updates.map(({ path }) => path));
    panes.forEach(({ active }, index) => { if (edited.has(active)) paneUI[index].reset(); });
    closeModal();
    await reconcileTabs();
    notify(t('Changes applied. Use Undo last project change to revert.'));
  }

  function openVaultMaintenance(kind: 'repair-vault-links' | 'consolidate-attachments', initial?: string) {
    if (kind === 'consolidate-attachments' && !model.vault?.storageCapabilities.fingerprintAttachments) return;
    maintenanceSelection = initial;
    return showModal(kind);
  }

  function openNewNoteDialog(folder = parentPath(activePath)) {
    newNoteFolder = folder;
    return showModal('new');
  }

  function openNewFolderNoteDialog(folder: string) {
    newNoteFolder = folder;
    const shown = showModal('new-folder-note');
    if (currentModal === 'new-folder-note') newTitle = fileName(folder);
    return shown;
  }

  async function createNote(event: SubmitEvent) {
    event.preventDefault();
    if (defaultTemplateRequest || model.busy) return;
    if (currentModal === 'new-template') return createTemplate();
    const title = newTitle;
    const folder = newNoteFolder;
    const modal = currentModal;
    const fixedPath = modal === 'new-folder-note' ? folderNoteFilePath(folder) : undefined;
    const template = event.submitter?.getAttribute('value') === 'plain' ? undefined : newNoteDefaultTemplate;
    if (!template) return createNamedNote(title, folder, undefined, fixedPath);

    const request = {};
    defaultTemplateRequest = request;
    modalError = '';
    try {
      if (!fixedPath) newNotePath(title, folder);
      const markdown = await readTemplate(template);
      if (defaultTemplateRequest !== request || currentModal !== modal || model.busy) return;
      if (templateFields(markdown).length) return openNoteFromTemplate(markdown);
      await createNamedNote(title, folder, (path) => renderTemplate(markdown, path, new Map()), fixedPath);
    } catch (error) {
      if (defaultTemplateRequest === request && currentModal === modal) modalError = message(error);
    } finally {
      if (defaultTemplateRequest === request) defaultTemplateRequest = undefined;
    }
  }

  function openCapture(request?: CaptureLaunch, fromTap = false) {
    if (currentModal === 'capture') {
      if (!mobileApp) field?.focus();
      return;
    }
    if (mobileApp) {
      const staged = request?.draftId ? mobileCaptureDrafts.find(({ id }) => id === request.draftId) : undefined;
      const restored = staged ?? (!request
        ? mobileCaptureDrafts.find(({ project, finished }) => !finished && (project === null || project === vaultKey)) : undefined);
      if (restored?.project && restored.project !== vaultKey) return;
      loadMobileCaptureDefault(vaultKey);
      mobileCaptureOptions = false;
      mobileCapture = restored ?? {
        id: request?.draftId ?? crypto.randomUUID(), project: vaultKey,
        text: request?.text ?? '', destination: request?.path ?? undefined,
      };
      mobileCaptureCustom = isCustomCaptureDestination(mobileCapture.destination);
      if (mobileCapture.text || mobileCapture.files?.length || mobileCapture.destination !== undefined) {
        updateMobileCapture({ ...mobileCapture, project: vaultKey });
      }
      return showModal('capture', undefined, undefined, fromTap);
    }
    captureLaunch = request && (request.path !== null || request.text !== null)
      ? { text: request.text ?? '', path: request.path ?? undefined }
      : undefined;
    return showModal('capture');
  }

  function canEditCover(document: NoteDocument) {
    return !model.busy && document.outsideVersion === undefined && !document.fileUnavailable
      && model.documents.get(document.active) === document;
  }

  function openNoteCover(index = focusedPane) {
    const path = panes[index]?.active;
    const document = path && model.documents.get(path);
    const vault = model.vault;
    if (!vault || !document || !canEditCover(document)) return;
    focusedPane = index;
    coverTarget = { document, path, vault };
    return showModal('set-note-cover');
  }

  function chooseNoteCover(path: string) {
    const target = coverTarget;
    try {
      if (!target || target.vault !== model.vault || target.path !== target.document.active || !canEditCover(target.document)) {
        throw new Error(t('The note changed. Reopen the cover picker.'));
      }
      if (!imageType(path) || !model.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) {
        throw new Error(t('This image is no longer in the project.'));
      }
      const source = target.document.draft;
      const image = '/' + encodePath(path);
      if (noteCover(frontmatter(source)?.text ?? '')?.target !== image) {
        applyNoteFrontmatter(target.document, source, writeNoteCover(source, { image, x: 50, y: 50 }));
      }
      closeModal();
    } catch (error) { modalError = message(error); }
  }

  function changeNoteCover(document: NoteDocument, image: string, position?: NoteCoverPosition) {
    if (!canEditCover(document)) return false;
    try {
      const source = document.draft;
      if (noteCover(frontmatter(source)?.text ?? '')?.target !== image) throw new Error(t('The note cover changed. Try again.'));
      const next = writeNoteCover(source, position ? { image, ...position } : null);
      if (next !== source) applyNoteFrontmatter(document, source, next);
      return true;
    } catch (error) { uiError = message(error); return false; }
  }

  function sendCaptureWindowReply(payload: CaptureWindowReply) {
    return emitTo(`${captureWindowPrefix}${getCurrentWindow().label}`, captureWindowReply, payload);
  }

  function captureWindowDestination() {
    const vault = model.vault;
    return vault ? { key: vault.root, name: vault.name } : null;
  }

  $effect(() => {
    if (!captureWindowOpened) return;
    const destination = captureWindowDestination();
    void sendCaptureWindowReply({ destination }).catch(() => undefined);
  });

  async function handleCaptureWindowRequest(request: CaptureWindowRequest) {
    if (!request) return sendCaptureWindowReply({ destination: captureWindowDestination() });
    const { id, project, text } = request;
    let reply: CaptureWindowReply;
    try {
      if (project !== model.vault?.root) throw new Error(t('The active project changed. Check the destination and try again.'));
      if (!text.trim()) throw new Error(t('Enter text to capture.'));
      reply = { id, path: await model.saveQuickCapture(text, new Date()) };
    } catch (error) { reply = { id, error: message(error) }; }
    await sendCaptureWindowReply(reply);
  }

  async function openCaptureWindow() {
    if (!model.vault || openingCaptureWindow) return;
    openingCaptureWindow = true;
    try {
      await (captureWindowListener ??= getCurrentWindow().listen<CaptureWindowRequest>(captureWindowRequest, ({ payload }) => {
        void handleCaptureWindowRequest(payload).catch((error) => { uiError = message(error); });
      }).catch((error) => {
        captureWindowListener = undefined;
        throw error;
      }));
      await invoke('open_capture_window', { title: t('Quick capture') });
      captureWindowOpened = true;
      if (currentModal === 'capture') closeModal();
    } catch (error) {
      if (currentModal === 'capture') modalError = message(error);
      else uiError = message(error);
    } finally { openingCaptureWindow = false; }
  }

  async function saveCaptureShortcut() {
    if (await invoke<boolean>('save_capture_shortcut')) notify(t('Quick Capture shortcut saved'));
  }

  async function createTimestampedNote() {
    const vault = model.vault;
    if (!vault || model.busy) return;
    const created = await model.createTimestampedNote(parentPath(activePath), new Date());
    await select({ path: created.path, kind: 'note' });
    if (view === 'read') setView('live');
    if (created.cursor) await placeNoteCursor(created.path, created.cursor, vault);
  }

  async function createMissingFolderNotes() {
    uiError = '';
    const { created, skipped } = await model.createMissingFolderNotes();
    if (created) notify(created === 1 ? t('Created 1 blank folder note.') : t('Created {count} blank folder notes.', { count: created }));
    else if (!skipped.length) notify(t('No missing folder notes.'));
    if (skipped.length) {
      uiError = skipped.length === 1 ? skipped[0] : t("Skipped {count} folders. {reason}", { count: skipped.length, reason: skipped[0] });
    }
  }

  async function createNamedNote(title: string, folder: string, content?: (path: string) => string | RenderedTemplate, fixedPath?: string) {
    if (model.busy) return;
    const vault = model.vault;
    let path: string;
    let cursor: number | undefined;
    let preservedCommands: number | undefined;
    modalError = '';
    try {
      if (fixedPath && !model.entries.some((entry) => entry.path === folder && entry.kind === 'folder')) {
        throw new Error(t('The folder is no longer available.'));
      }
      path = fixedPath ? projectFileDestination(fixedPath, fileName(fixedPath), folder) : newNotePath(title, folder);
      const result = content?.(path);
      const markdown = typeof result === 'string' ? result : result?.markdown ?? model.newNoteMarkdown();
      if (result && typeof result !== 'string') ({ cursor, preservedCommands } = result);
      else if (result === undefined && markdown) cursor = markdown.length;
      await model.createNote(path, markdown);
    } catch (error) {
      modalError = message(error);
      return;
    }
    closeModal();
    if (mobileApp && compact) drawer = undefined;
    await select({ path, kind: 'note' });
    if (view === 'read') setView('live');
    if (cursor !== undefined) await placeNoteCursor(path, cursor, vault);
    notifyTemplateWarning(preservedCommands);
  }

  function notifyTemplateWarning(count?: number) {
    if (!count) return false;
    notify(count === 1 ? t('1 unsupported or unresolved template command was left as text.') : t('{count} unsupported or unresolved template commands were left as text.', { count }));
    return true;
  }

  async function placeNoteCursor(path: string, cursor: number, vault: typeof model.vault) {
    await tick();
    if (!currentModal && model.vault === vault && activePath === path) activeEditor?.placeNoteCursor(cursor);
  }

  async function createLinkedNote(path: string, index: number) {
    const vault = model.vault;
    if (model.busy || !vault) return;
    const markdown = model.newNoteMarkdown();
    try { await model.createNote(path, markdown); }
    catch (error) {
      if (currentModal === 'linked-note') modalError = message(error);
      else uiError = message(error);
      return;
    }
    if (currentModal === 'linked-note') closeModal();
    if (await openFileTab(path, index)) {
      if (view === 'read') setView('live');
      if (markdown && index === focusedPane) await placeNoteCursor(path, markdown.length, vault);
    }
  }

  function openInsertTemplate(slash?: SlashQuery) {
    if (!model.vault) return;
    const target = captureNoteInsertion();
    if (!target) return;
    templateTarget = { ...target, slash };
    return showModal('insert-template');
  }

  async function readTemplate(path: string) {
    const vault = model.vault;
    const paths = availableTemplates;
    if (!vault || !paths.includes(path)) throw new Error(t('This template is no longer available.'));
    const markdown = await expandTemplate(path, async (path) => {
      if (model.vault !== vault) throw new Error(t('The active project changed.'));
      return sharedTemplates.get(path) ?? model.documents.get(path)?.draft ?? vault.readNote(path);
    }, paths, templateFolder);
    if (model.vault !== vault) throw new Error(t('The active project changed.'));
    return markdown;
  }

  async function insertTemplate(markdown: string, answers: TemplateAnswers) {
    const target = templateTarget;
    if (!target || !applyTemplate(target, markdown, answers)) {
      modalError = t('Note changed. Reopen the template picker to insert here.');
      return;
    }
    closeModal();
    await tick();
    if (!currentModal && activeEditor === target.editor) target.editor.focus();
  }

  async function openNamedTemplate(path: string, slash?: SlashQuery) {
    const insertion = captureNoteInsertion();
    if (!insertion?.vault) return;
    const target = { ...insertion, slash };
    const markdown = await readTemplate(path);
    if (currentModal || !canApplyNoteInsertion(target)) return;
    if (templateFields(markdown).length) {
      namedTemplate = { target, path, markdown };
      return showModal('named-template');
    }
    if (!applyTemplate(target, markdown, new Map())) throw new Error(t('The active note changed. Run the template command again.'));
    target.editor.focus();
  }

  function applyTemplate(target: NoteInsertionTarget & { slash?: SlashQuery }, markdown: string, answers: TemplateAnswers) {
    if (!canApplyNoteInsertion(target)) return false;
    const selection = target.slash ? '' : target.note.slice(target.selection.from, target.selection.to);
    const rendered = renderTemplate(markdown, target.path, answers, { selection });
    const inserted = target.editor.insertTemplate(rendered, target, target.slash);
    if (inserted) notifyTemplateWarning(rendered.preservedCommands);
    return inserted;
  }

  function submitNamedTemplate(markdown: string, answers: TemplateAnswers) {
    if (!namedTemplate) return;
    const { target } = namedTemplate;
    try {
      if (!applyTemplate(target, markdown, answers)) throw new Error(t('The active note changed. Run the template command again.'));
      closeModal();
      target.editor.focus();
    } catch (error) { modalError = message(error); }
  }

  function openSelectionTemplate() {
    const target = captureNoteInsertion();
    if (!target?.vault || !target.note.slice(target.selection.from, target.selection.to).trim()) return;
    selectionTemplate = target;
    return showModal('selection-template');
  }

  async function saveSelectionTemplate(event: SubmitEvent) {
    event.preventDefault();
    const target = selectionTemplate;
    if (!target || model.busy) return;
    modalError = '';
    try {
      if (model.vault !== target.vault) throw new Error(t('The active project changed.'));
      const path = newNotePath(newTitle, templateFolder);
      await model.createNote(path, target.note.slice(target.selection.from, target.selection.to));
      closeModal();
      if (activeEditor === target.editor) target.editor.focus();
      notify(t("Template saved · {path}", { path }));
    } catch (error) { modalError = message(error); }
  }

  function openNoteFromTemplate(markdown?: string) {
    if (!model.vault || model.busy) return;
    templateNoteFolder = creatingNote ? newNoteFolder : pathInFolder(activePath, templateFolder) ? '' : parentPath(activePath);
    templateNoteName = creatingNote ? newTitle : '';
    templateFolderNotePath = currentModal === 'new-folder-note' ? folderNoteFilePath(newNoteFolder) : undefined;
    templateNoteSource = markdown;
    initialTemplatePath = undefined;
    return showModal('note-from-template');
  }

  function openTemplateFromPicker() {
    if (model.busy) return;
    const shown = showModal('new-template');
    if (currentModal === 'new-template') creatingTemplateFromPicker = true;
    return shown;
  }

  async function createTemplate() {
    if (!creatingTemplateFromPicker) return createNamedNote(newTitle, templateFolder, () => templateDraft);
    const vault = model.vault;
    modalError = '';
    try {
      const path = newNotePath(newTitle, templateFolder);
      await model.createNote(path, templateDraft);
      if (model.vault !== vault || currentModal !== 'new-template') return;
      initialTemplatePath = path;
      return showModal('note-from-template');
    } catch (error) {
      if (model.vault === vault && currentModal === 'new-template') modalError = message(error);
    }
  }

  async function openNamedNoteFromTemplate(path: string) {
    const vault = model.vault;
    const destination = activePath;
    const markdown = await readTemplate(path);
    if (vault === model.vault && destination === activePath && !currentModal) return openNoteFromTemplate(markdown);
  }

  function createNoteFromTemplate(markdown: string, answers: TemplateAnswers, title: string) {
    return createNamedNote(title, templateNoteFolder, (path) => renderTemplate(markdown, path, answers), templateFolderNotePath);
  }

  async function runNoteCreationRule(rule: NoteCreationRule, source: string) {
    const vault = model.vault;
    const index = focusedPane;
    if (!vault || model.busy || currentModal) return false;
    const now = new Date();
    const path = noteCreationRulePath(rule, now);
    let markdown: string | undefined;

    async function apply(answers?: TemplateAnswers) {
      if (model.vault !== vault) return false;
      let rendered: RenderedTemplate | undefined;
      let proposedPath = path;
      const note = await model.applyNoteCreationRule(path, rule.reopen, async (destination) => {
        proposedPath = destination;
        if (source === 'new') {
          const text = model.newNoteMarkdown('', now);
          rendered = { markdown: text, cursor: text.length };
        } else {
          markdown ??= await readTemplate(source.slice('create-from-template:'.length));
          if (!answers && templateFields(markdown).length) return;
          rendered = renderTemplate(markdown, destination, answers ?? new Map(), { now });
        }
        return rendered.markdown;
      });
      if (model.vault !== vault) return false;
      if (!note) {
        if (!markdown || currentModal) return false;
        ruleTemplate = { path: proposedPath, markdown, apply: async (answers) => {
          modalError = '';
          try { await apply(answers); }
          catch (error) { if (currentModal === 'note-from-template') modalError = message(error); }
        } };
        await showModal('note-from-template');
        return;
      }
      if (answers && currentModal === 'note-from-template') closeModal();
      if (mobileApp && compact) drawer = undefined;
      if (await openFileTab(note.path, index) && note.created) {
        if (view === 'read') setView('live');
        if (rendered?.cursor !== undefined) await placeNoteCursor(note.path, rendered.cursor, vault);
        notifyTemplateWarning(rendered?.preservedCommands);
      }
    }

    return apply();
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
        const noteError = await model.createFolder(path, { createNote: treePreferences.createFolderNotes });
        revealFolder = { path };
        closeModal();
        if (noteError) uiError = noteError;
        else notify(t('Folder created'));
      } else {
        const path = newNotePath(newTitle, parentPath(managedPath));
        await model.duplicateNote(managedPath, path);
        closeModal();
        await select({ path, kind: 'note' });
        notify(t('Note duplicated'));
      }
    } catch (error) { modalError = message(error); }
  }

  async function changeVaultPaths(event: SubmitEvent) {
    event.preventDefault();
    if (model.busy) return;
    modalError = '';
    const kind = currentModal;
    const batch = kind === 'move' || kind === 'rename-pattern' || kind === 'archive-files';
    const preview = batch ? movePreview : undefined;
    if (batch && !preview?.count) return;
    try {
      const requested = preview?.requested ?? new Map([[managedPath, kind === 'rename-folder' ? newFolderPath(newTitle, parentPath(managedPath))
          : kind === 'rename-attachment' ? renameAttachmentPath(managedPath, newTitle) : newNotePath(newTitle, parentPath(managedPath))]]);
      const { paths, updated } = await relocateVaultPaths(requested, preview?.createArchive, undefined, false,
        moveAttachments ? moveOwner : undefined);
      const moved = [...requested.keys()].filter((path) => paths.has(path)).length;
      if (moved) {
        if (kind === 'rename-folder') revealFolder = { path: paths.get(managedPath) ?? '' };
        if (kind === 'move') revealFolder = { path: moveFolder };
        if (kind === 'archive-files') revealFolder = { path: parentPath([...paths.values()][0]) };
        const action = kind === 'rename-folder' ? t('Folder renamed') : kind === 'rename' ? t('Note renamed') : kind === 'rename-attachment' ? t('Attachment renamed')
          : moved === 1 && model.entries.some(({ kind, path }) => kind === 'folder' && path === paths.get(movePaths[0])) ? t('Folder moved')
          : kind === 'move' && moved > 1 ? t('{count} items moved', { count: moved })
          : kind === 'archive-files' ? moved === 1 ? t('1 file archived') : t('{count} files archived', { count: moved })
          : kind === 'rename-pattern' ? moved === 1 ? t('1 file renamed') : t('{count} files renamed', { count: moved })
          : moved === 1 ? t('1 file moved') : t('{count} files moved', { count: moved });
        notifyRelocation(action, updated);
      }
      if (batch && !resumePalette) changeTreeSelection();
      closeModal();
    } catch (error) {
      if (error instanceof RelocationError) {
        managedPath = error.paths.get(managedPath) ?? managedPath;
        movePaths = movePaths.map((path) => error.paths.get(path) ?? path);
      }
      modalError = message(error);
    }
  }

  async function moveTreeEntry(entry: VaultEntry, folder: string) {
    if (model.busy) return;
    if (entry.kind === 'note' && model.vault && !model.vault.synced && folder !== parentPath(entry.path)) {
      const source = model.noteSourceSnapshot(entry.path);
      if (source && noteAttachmentReferences(source).links.some(link => {
        const target = model.resolver.resolve(entry.path, link);
        return target && !isMarkdown(target) && parentPath(target) !== folder;
      })) {
        const dialog = openMoveDialog([entry.path]);
        moveFolder = folder;
        return dialog;
      }
    }
    movingTreeEntry = true;
    uiError = '';
    try {
      const to = folder ? `${folder}/${fileName(entry.path)}` : fileName(entry.path);
      const { paths, updated } = await relocateVaultPaths(new Map([[entry.path, to]]));
      if (!paths.size) return;
      revealFolder = { path: folder };
      notifyRelocation(entry.kind === 'folder' ? t('Folder moved') : entry.kind === 'note' ? t('Note moved') : t('File moved'), updated);
    } catch (error) { uiError = message(error); }
    finally { movingTreeEntry = false; }
  }

  async function renameInlineTitle(document: NoteDocument, title: string) {
    const path = document.active;
    if (pendingTitle || model.busy || model.documents.get(path) !== document || title.trim() === noteTitle(path)) return;
    uiError = '';
    try {
      const destination = newNotePath(title, parentPath(path));
      if (destination === path) return;
      pendingTitle = { path, title: noteTitle(destination) };
      const { paths, updated } = await relocateVaultPaths(new Map([[path, destination]]), false, undefined, true);
      if (paths.size) notifyRelocation(t('Note renamed'), updated);
    } catch (error) { uiError = message(error); }
    finally { pendingTitle = undefined; }
  }

  function displayedNoteTitle(path: string) {
    return pendingTitle?.path === path ? pendingTitle.title : noteTitle(path);
  }

  function notifyRelocation(action: string, updated: number) {
    notify(!updated ? action : updated === 1 ? t('{action} · Links updated in 1 note', { action }) : t('{action} · Links updated in {count} notes', { action, count: updated }));
  }

  async function relocateVaultPaths(requested: ReadonlyMap<string, string>, createArchive = false,
    plugin?: Parameters<typeof model.relocateFiles>[2], backgroundPreparation = false, attachmentOwner?: string) {
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      return await model.relocateFiles(requested, createArchive, plugin, retargetVaultPaths, backgroundPreparation, attachmentOwner);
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
    if ([...projectIcons.keys()].some((path) => paths.has(path))) {
      const next = new Map([...projectIcons].filter(([path]) => !paths.has(path)));
      for (const [path, icon] of projectIcons) if (paths.has(path)) next.set(target(path), icon);
      try { changeProjectIcons(next); }
      catch (error) { uiError = message(error); }
    }
    if (recordingNote) recordingNote = target(recordingNote);
    panes = panes.map((current) => retargetTabs(current, paths));
    if (selectedFiles) selectedFiles = new Set([...selectedFiles].map(target));
    const location = treePreferences.attachments;
    const folderMoved = location.mode === 'shared' && paths.has(location.folder);
    const folders = retargetFolderSorting(treePreferences.folders, paths);
    if (folders !== treePreferences.folders || folderMoved || treePreferences.hidden.some((path) => paths.has(path))) {
      setTreePreferences({ ...treePreferences, folders, hidden: [...new Set(treePreferences.hidden.map(target))],
        attachments: folderMoved ? { ...location, folder: target(location.folder) } : location });
    }
    const updated = bookmarks.map((bookmark) => {
      if (bookmark.vault !== root || bookmark.kind === 'group' || bookmark.kind === 'search' || !bookmark.path || !paths.has(bookmark.path)) return bookmark;
      return { ...bookmark, path: target(bookmark.path) };
    });
    bookmarks = [...new Map(updated.map((bookmark) => [JSON.stringify([bookmark.vault, bookmarkId(bookmark)]), bookmark])).values()];
    saveBookmarks(bookmarks);

    let retargeted = false;
    const updatedWorkspaces = savedWorkspaces.map((workspace) => {
      if (workspace.vault !== root || !workspace.panes.some(({ tabs }) => tabs.some((tab) => paths.has(tab.path)))) return workspace;
      retargeted = true;
      return { ...workspace, panes: workspace.panes.map((pane) => ({
        ...pane, tabs: retargetTabList(pane.tabs, paths), active: target(pane.active),
      })) };
    });
    if (retargeted) {
      savedWorkspaces = updatedWorkspaces;
      try { writeSavedWorkspaces(updatedWorkspaces); }
      catch (error) { uiError = t("Could not update saved workspace paths. {reason}", { reason: message(error) }); }
    }

    const headings = { ...theme.headings };
    let headingsMoved = false;
    for (const [path, destination] of paths) {
      for (const mode of ['light', 'dark']) {
        const oldKey = JSON.stringify([mode, root, path]);
        if (!headings[oldKey]) continue;
        const newKey = JSON.stringify([mode, root, destination]);
        headings[newKey] = { ...headings[newKey], ...headings[oldKey] };
        delete headings[oldKey];
        headingsMoved = true;
      }
    }
    if (headingsMoved) updateTheme({ ...theme, headings });
  }

  async function deleteNote(path: string) {
    const vault = model.vault;
    if (!vault || model.busy) return;
    const accepted = await confirm(vault.synced ? t("Delete “{title}” on all synced devices?", { title: noteTitle(path) }) : t("Move “{title}” to {trashFolder} in this project?", { title: noteTitle(path), trashFolder }), {
      title: t('Delete note'), kind: 'warning', okLabel: vault.synced ? t('Delete everywhere') : t('Move to Trash'), cancelLabel: t('Cancel'),
    });
    if (!accepted || model.vault !== vault) return;
    await model.trashNote(path);
    await reconcileTabs();
    notify(vault.synced ? t('Note deletion queued') : t("Note moved to {trashFolder}", { trashFolder }));
  }

  async function trashTreeSelection(vault: DesktopVault, entries: readonly VaultEntry[]) {
    const roots = new Set(selectionRoots(entries.map(({ path }) => path)));
    const question = vault.synced ? t('Delete these notes on all synced devices?') : t('Move these items and their contents to Lode Trash?');
    const accepted = await confirm([question, ...roots].join('\n'), {
      title: t('Trash selected items'), kind: 'warning', okLabel: vault.synced ? t('Delete everywhere') : t('Move to Trash'), cancelLabel: t('Cancel'),
    });
    if (!accepted || model.vault !== vault) return;
    await model.trashEntries(vault, entries.filter(({ path }) => roots.has(path)));
    changeTreeSelection();
    await reconcileTabs();
    notify(vault.synced ? t('Note deletions queued') : t('Selected items moved to Lode Trash'));
  }

  async function confirmAttachmentTrash(vault: DesktopVault, paths: string[], removedLinks: boolean) {
    const single = paths.length === 1;
    const values = { path: paths[0], count: paths.length, trashFolder };
    const question = vault.synced
      ? single ? t('Delete “{path}” from Sync?', values) : t('Delete these {count} attachments from Sync?', values)
      : single ? t('Move “{path}” to {trashFolder}?', values) : t('Move these {count} attachments to {trashFolder}?', values);
    const prompt = removedLinks
      ? single ? t('The last project link to this attachment was removed. {question}', { question })
        : t('The last project links to these attachments were removed. {question}', { question }) + '\n\n' + paths.join('\n')
      : t('{question} Existing links to the attachment may stop working.', { question });
    const accepted = await confirm(prompt, {
      title: removedLinks ? (single ? t('Attachment link removed') : t('Attachment links removed')) : t('Delete attachment'),
      kind: 'warning', okLabel: vault.synced ? t('Delete from Sync') : t('Move to Trash'), cancelLabel: removedLinks ? (single ? t('Keep file') : t('Keep files')) : t('Cancel'),
    });
    if (!accepted || model.vault !== vault) return;
    await model.trashAttachments(vault, paths, removedLinks);
    await reconcileTabs();
    notify(vault.synced ? t('Attachment deletion queued') : single ? t('Attachment moved to {trashFolder}', values) : t('{count} attachments moved to {trashFolder}', values));
  }

  function hasLinkMarker(doc: Text) {
    const lines = doc.iterLines();
    while (!lines.next().done) if (lines.value.includes('[')) return true;
    return false;
  }

  function changeEditorNote(note: NoteDocument, update: ViewUpdate, changes: number) {
    const vault = model.vault;
    const before = note.draftDocument;
    const after = update.state.doc;
    if (vault && !vault.synced && !before.eq(after)) {
      const previous = attachmentLinkEdits.get(note);
      if (previous?.path !== note.active || previous.revision !== note.documentRevision) {
        if (!draftsWithoutLinkMarkers.has(before) && hasLinkMarker(before)) {
          attachmentLinkEdits.set(note, { path: note.active, source: before, revision: note.documentRevision });
        } else if (before === update.startState.doc) {
          // If the old draft has no link markers, only inserted text can add one.
          let insertedMarker = false;
          update.changes.iterChanges((_from, _to, _fromNew, _toNew, inserted) => { insertedMarker ||= hasLinkMarker(inserted); });
          if (!insertedMarker) draftsWithoutLinkMarkers.add(after);
        }
      }
      if (attachmentLinkEdits.size) scheduleAttachmentLinkCheck(vault);
    }
    note.changeFromEditor(after, changes);
  }

  function scheduleAttachmentLinkCheck(vault: DesktopVault) {
    clearTimeout(attachmentLinkTimer);
    attachmentLinkCheck?.abort();
    const controller = attachmentLinkCheck = new AbortController();
    attachmentLinkTimer = setTimeout(() => void checkRemovedAttachmentLinks(vault, controller.signal), 900);
  }

  async function checkRemovedAttachmentLinks(vault: DesktopVault, signal: AbortSignal) {
    if (signal.aborted || model.vault !== vault) return;
    const blocked = () => model.busy || currentModal || menuRequest || document.querySelector('.confirmation-dialog[open]');
    if (blocked()) return scheduleAttachmentLinkCheck(vault);
    let unused: string[] = [];
    try {
      const candidates = new Set<string>();
      for (const [note, { path, source, revision }] of attachmentLinkEdits) {
        if (note.active !== path || note.documentRevision !== revision || model.documents.get(path) !== note) continue;
        for (const attachment of model.removedAttachmentLinks(path, markdownSnapshot(source), note.draft)) candidates.add(attachment);
      }
      if (candidates.size) unused = await model.unusedAttachments(vault, [...candidates], signal);
    } catch { /* Preserve files when the project links could not be checked. */ }
    if (signal.aborted || model.vault !== vault) return;
    if (unused.length && blocked()) return scheduleAttachmentLinkCheck(vault);
    attachmentLinkEdits.clear();
    if (unused.length) {
      try { await confirmAttachmentTrash(vault, unused, true); }
      catch (error) { uiError = message(error); }
    }
  }

  async function refresh() {
    uiError = '';
    const vault = model.vault;
    await model.refresh(retargetVaultPaths);
    if (vault && model.vault === vault) void readProjectSettings(vault);
    await reconcileTabs();
  }

  function chooseCaptureProject() {
    if (!mobileApp) return switchVault(recentVaults[0]);
    shortcutProject = 'capture';
    return openFolder();
  }

  async function saveCapture(event: SubmitEvent) {
    event.preventDefault();
    if (!model.vault || !capture.text.trim() || model.busy) return;
    modalError = '';
    try {
      const path = await model.saveQuickCapture(capture.text, new Date(), capture.path);
      capture.text = '';
      closeModal();
      notify(t("Saved to {path}", { path }));
    } catch (error) { modalError = message(error); }
  }

  function submitCaptureShortcut(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function loadMobileCaptureDefault(project: string | null) {
    mobileCaptureDefault = undefined;
    try {
      if (project) mobileCaptureDefault = localStorage.getItem(captureDestinationKey(project)) ?? undefined;
    } catch { /* Use Quick Capture when preferences are unavailable. */ }
  }

  function isCustomCaptureDestination(destination?: string) {
    return destination !== undefined && destination !== 'today' && destination !== quickCapturePath &&
      !model.notes.some(({ path }) => path === destination);
  }

  function persistMobileCaptures(drafts: MobileCaptureDraft[]) {
    mobileCaptureDrafts = drafts;
    try {
      localStorage.setItem(captureDraftsKey, JSON.stringify(drafts));
      return true;
    } catch {
      const warning = t('Drafts could not be saved on this device.');
      if (currentModal === 'capture') modalError = warning;
      else notify(warning);
      return false;
    }
  }

  function updateMobileCapture(draft: MobileCaptureDraft) {
    mobileCapture = draft;
    const others = mobileCaptureDrafts.filter(({ id }) => id !== draft.id);
    if (draft.text || draft.files?.length || draft.destination !== undefined) persistMobileCaptures([draft, ...others]);
    else if (others.length !== mobileCaptureDrafts.length) persistMobileCaptures(others);
  }

  function stageMobileCaptures(requests: CaptureLaunch[]) {
    const additions: MobileCaptureDraft[] = [];
    const launches = requests.map((request) => {
      if (request.today || request.direct || request.text === null && request.path === null) return request;
      const id = request.draftId ?? crypto.randomUUID();
      if (!mobileCaptureDrafts.some((draft) => draft.id === id)) {
        additions.push({ id, project: vaultKey, text: request.text ?? '', destination: request.path ?? undefined });
      }
      return { ...request, draftId: id };
    });
    if (additions.length) persistMobileCaptures([...mobileCaptureDrafts, ...additions]);
    return launches;
  }

  function selectMobileCaptureDraft(draft?: MobileCaptureDraft) {
    mobileCaptureOptions = false;
    mobileCaptureCustom = isCustomCaptureDestination(draft?.destination);
    mobileCapture = draft ?? { id: crypto.randomUUID(), project: vaultKey, text: '' };
    if (draft) captureRequests = captureRequests.filter(({ draftId }) => draftId !== draft.id);
    modalError = '';
    flushSync();
    dialog.querySelector<HTMLElement>(draft ? '#modal-title' : '#capture-text')?.focus();
  }

  async function clearFinishedShares() {
    const received = mobileCaptureDrafts.filter(({ finished }) => finished).map(({ id }) => id);
    if (!received.length) return;
    await invoke('shared_captures', { received });
    persistMobileCaptures(mobileCaptureDrafts.filter(({ id }) => !received.includes(id)));
  }

  function discardMobileCapture() {
    const draft = mobileCapture;
    if (!draft) return;
    const { id } = draft;
    const others = mobileCaptureDrafts.filter((saved) => saved.id !== id);
    persistMobileCaptures(draft.files?.length ? [...others, { ...draft, finished: true }] : others);
    captureRequests = captureRequests.filter(({ draftId }) => draftId !== id);
    mobileCapture = undefined;
    closeModal();
    if (draft.files?.length) void clearFinishedShares().catch(() => { uiError = t('Could not open shared captures.'); });
  }

  function saveMobileCaptureDefault(destination: string) {
    if (!vaultKey || !destination) return;
    try {
      if (destination !== 'today') model.validateCaptureDestination(destination);
      localStorage.setItem(captureDestinationKey(vaultKey), destination);
      mobileCaptureDefault = destination;
      notify(t('Default capture destination saved.'));
    } catch (error) { modalError = message(error); }
  }

  async function copyDirectCaptureShortcut() {
    const project = vaultKey;
    if (!project) return;
    try {
      if (captureShortcut?.project !== project) {
        const shortcut = { project, token: crypto.randomUUID() };
        localStorage.setItem(captureShortcutKey, JSON.stringify(shortcut));
        captureShortcut = shortcut;
      }
      await navigator.clipboard.writeText(`lode://capture?direct=${captureShortcut.token}&text=`);
      notify(t('Quick Capture shortcut copied.'));
    } catch (error) { modalError = message(error); }
  }

  function disableDirectCaptureShortcut() {
    try {
      localStorage.removeItem(captureShortcutKey);
      captureShortcut = undefined;
    } catch (error) { modalError = message(error); }
  }

  function showCaptureSaved(vault: NonNullable<typeof model.vault>, path: string) {
    notify(t('Saved to {path}', { path }));
    captureSavedNote = { vault, path };
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { feedback = ''; captureSavedNote = undefined; }, 6500);
  }

  function openSavedCapture() {
    const saved = captureSavedNote;
    if (!saved || saved.vault !== model.vault) return;
    feedback = '';
    captureSavedNote = undefined;
    void openFileTab(saved.path);
  }

  async function saveDirectCapture(request: CaptureLaunch) {
    const vault = model.vault;
    if (!vault || !request.text) return;
    try {
      const path = await model.saveQuickCapture(request.text, new Date());
      showCaptureSaved(vault, path);
    } catch (error) {
      void openCapture({ ...request, direct: undefined });
      modalError = message(error);
    }
  }

  async function saveMobileCapture(event: SubmitEvent) {
    event.preventDefault();
    const draft = mobileCapture;
    const vault = model.vault;
    if (!vault || !draft || !hasCaptureContent(draft) || model.busy || mobileCaptureSaving ||
        draft.project !== null && draft.project !== vault.root) return;
    mobileCaptureSaving = true;
    modalError = '';
    try {
      const now = new Date();
      const destination = draft.destination ?? mobileCaptureDefault ?? quickCapturePath;
      const daily = destination === 'today' ? journalNote('daily', now, builtInSettings.journal.daily) : undefined;
      const path = await model.saveQuickCapture(draft.text, now, daily?.path ?? destination, daily ? async () => {
        const template = journalTemplatePath('daily');
        if (!template) return model.newNoteMarkdown(daily.markdown, now);
        const markdown = await readTemplate(template);
        const answers = new Map(templateFields(markdown).map(({ label, defaultValue }) => [label, defaultValue ?? '']));
        return renderTemplate(markdown, daily.path, answers, { now, date: daily.date }).markdown;
      } : undefined, draft.files?.length ? {
        files: draft.files,
        location: treePreferences.attachments,
        read: (index) => readSharedCaptureFile(draft.id, index).catch(() => { throw new Error(t('Could not open shared captures.')); }),
        saved: (index, path) => {
          const current = mobileCapture ?? draft;
          const files = current.files?.map((file, position) => position === index ? { ...file, path } : file);
          updateMobileCapture({ ...current, project: vault.root, files });
        },
      } : undefined);
      mobileCaptureSaving = false;
      discardMobileCapture();
      showCaptureSaved(vault, path);
    } catch (error) { modalError = message(error); }
    finally { mobileCaptureSaving = false; }
  }

  function noteHasSyncConflict(path: string) {
    return model.vault instanceof MobileSyncVault
      ? model.entries.some((entry) => entry.path === path && entry.syncConflict)
      : desktopSyncRound?.activity?.conflictNotes?.includes(path);
  }

  async function openSyncNoteConflict(path: string, trigger: HTMLButtonElement) {
    const vault = model.vault;
    if (!vault || !await model.flush() || model.vault !== vault) return;
    if (vault instanceof MobileSyncVault) {
      const item = vault.itemAt(path);
      if (!item) return;
      conflictReview = mobileNoteConflict(vault.project.id, item);
    } else {
      conflictReview = desktopNoteConflict(vault, path);
    }
    await showModal('sync-note-conflict', trigger);
  }

  function syncConflictResolved() {
    closeModal();
    if (model.vault?.synced) wakeMobileSync();
    else wakeDesktopSync();
    void refresh();
  }

  async function checkVaultTree(paths: ReadonlySet<string>, reconcile: boolean, signal: AbortSignal) {
    const changed = await model.refreshTree({ paths, reconcile, signal });
    if (changed === undefined) return false;
    if (signal.aborted) return true;
    if (reconcile) void pluginTransfers.prune().catch(() => {});
    if (changed) await reconcileTabs();
    if (!signal.aborted && paths.size) {
      const [, updated] = await Promise.all([checkEditorFile(true, paths), model.refreshWatchedFiles(paths, signal)]);
      return updated;
    }
    return true;
  }

  function availableTabs() {
    return new Set([...model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path), ...model.documents.keys(),
      ...communityTabs.keys(), ...trustedPlugins.views.map(({ path }) => path), ...Object.keys(searchTabs)]);
  }

  async function reconcileTabs() {
    const available = availableTabs();
    pruneSelection(visibleTree);
    const next = panes.map((current) => pruneTabs(current, available));
    if (next.some((current, index) => current !== panes[index])) await changePanes(next);
  }

  async function reload(document: NoteDocument) {
    const path = document.active;
    if (model.busy || model.documents.get(path) !== document) return;
    if (document.dirty && !(await confirm(t("Replace the unsaved draft of “{title}” with the version on disk?", { title: noteTitle(path) }), {
      title: t('Reload note'), kind: 'warning', okLabel: t('Reload'), cancelLabel: t('Cancel'),
    }))) return;
    if (document.active === path && model.documents.get(path) === document && await document.reloadDraft()) notify(t('Note reloaded from disk'));
  }

  async function saveAttachmentCopy(vault: DesktopVault, path: string) {
    const status = await vault.exportAttachment(path);
    if (status) notify(status);
  }

  async function openRecovery(path?: string) {
    const vault = model.vault;
    if (!vault) return;
    const request = ++recoveryRequest;
    recoveryPath = path;
    loadingRecovery = true;
    selectedRecovery = undefined;
    recoveryItems = [];
    await showModal('recovery');
    try {
      const versions = await model.recoveryItems();
      if (request !== recoveryRequest || currentModal !== 'recovery' || model.vault !== vault) return;
      recoveryItems = path ? versions.filter((item) => item.path === path) : versions;
      selectedRecovery = recoveryItems.find((item) => item.path === activePath) ?? recoveryItems[0];
    } catch (error) {
      if (request === recoveryRequest && currentModal === 'recovery') modalError = message(error);
    } finally {
      if (request === recoveryRequest) loadingRecovery = false;
    }
  }

  async function recover(item: RecoveryItem, replace: boolean) {
    modalError = '';
    try {
      if (replace) {
        if (!(await confirm(t("Restore this version of “{title}”? File Recovery keeps the current version.", { title: noteTitle(item.path) }), {
          title: t('Restore note'), kind: 'warning', okLabel: t('Restore'), cancelLabel: t('Cancel'),
        }))) return;
        if (!(await model.restoreRecovery(item))) return;
        closeModal();
        await select({ path: item.path, kind: 'note' });
        notify(t('Note restored'));
      } else {
        const copy = await model.recoverCopy(item);
        if (!copy) return;
        closeModal();
        await select({ path: copy.path, kind: 'note' });
        notify(t('Recovered as a new note'));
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
    if (resolved) notify(use === 'mine' ? t('Your edits were saved') : t('Other version opened'));
  }

  async function resolveMissingNote(action: 'copy' | 'discard', document: NoteDocument, index = focusedPane) {
    const path = document.active;
    if (action === 'discard' && !(await confirm(t("Discard the unsaved draft of “{title}”?", { title: noteTitle(path) }), {
      title: t('Discard draft'), kind: 'warning', okLabel: t('Discard'), cancelLabel: t('Cancel'),
    }))) return;
    const result = await model.resolveMissingNote(document, action);
    if (!result) {
      if (document.outsideVersion === undefined && currentModal === 'compare') closeModal();
      return;
    }
    if (currentModal === 'compare') closeModal();
    if (result.copy) {
      const paths = new Map([[path, result.copy.path]]);
      await changePanes(panes.map((pane) => retargetTabs(pane, paths)), index);
      notify(t('Draft saved as a copy'));
    } else {
      await reconcileTabs();
      notify(t('Draft discarded'));
    }
  }

  async function copy(text: string, reportWorkspaceError = true) {
    try {
      await navigator.clipboard.writeText(text);
      notify(t('Copied to clipboard'));
    } catch (error) {
      if (!reportWorkspaceError) throw error;
      uiError = message(error);
    }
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
    pdfStatus = t('PDF import cancelled.');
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
    ocrSetupStatus = t('Preparing OCR…');
    try {
      await installOcr(options.language);
      setPdfOcr(options);
      ocrSetupStatus = t('OCR is ready to use offline.');
    } catch (error) {
      ocrSetupStatus = t("Could not download or save OCR. Check your connection and try again. {reason}", { reason: message(error) });
    } finally { ocrSetupBusy = false; }
  }

  async function clearOcr() {
    if (ocrSetupBusy) return;
    ocrSetupBusy = true;
    try {
      await removeOcrDownloads();
      if (pdfOcr?.mode !== 'native') setPdfOcr();
      ocrSetupStatus = t('OCR downloads removed.');
    } catch (error) {
      ocrSetupStatus = t("Could not remove OCR downloads. {reason}", { reason: message(error) });
    } finally { ocrSetupBusy = false; }
  }

  function pdfFiles(transfer: DataTransfer) {
    return transferAttachments(transfer).map(({ file }) => file).filter(isPdfFile);
  }

  async function saveImportedPdf(path: string, markdown: string, details: PdfImportDetails) {
    if (currentModal !== 'import-pdf' || !dialog.open) return;
    await model.createNote(path, model.newNoteMarkdown(markdown));
    closeModal();
    await select({ path, kind: 'note' });
    if (view === 'read') setView('live');
    notify(t('PDF imported as Markdown.') + pdfImportDetails(details));
  }

  async function importPdf(files: File[]) {
    resetPasteJob();
    modalError = '';
    if (files.length !== 1 || !isPdfFile(files[0])) {
      modalError = files.length > 1 ? t('Import one PDF at a time.') : t('Choose a PDF.');
      return;
    }
    const [file] = files;
    const job = new AbortController();
    pdfJob = job;
    pdfProgress = { phase: 'open' };
    pdfStatus = t('Importing {name}…', { name: file.name || 'PDF' });
    const ocr = pdfOcr;
    try {
      const result = await importPdfFile(file, job.signal, (progress) => {
        if (pdfJob === job) pdfProgress = progress;
      }, { plain: pastePlain, ocr });
      if (pdfJob !== job || !dialog.open) return;
      if (result.text) pasteResult = result.text;
      pdfStatus = result.text ? t('PDF text imported.') + pdfImportDetails(result) : noPdfText(ocr);
    } catch (error) {
      if (pdfJob !== job || !dialog.open) return;
      pdfStatus = '';
      modalError = t("Could not import PDF. {reason}", { reason: message(error) });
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
    if (source === 'pdf') notify(t('PDF pasted as Markdown.') + (details ? pdfImportDetails(details) : ''));
    if (source === 'html') notify(t('Pasted as Markdown'));
  }

  function finishJournalTemplate(answers?: TemplateAnswers) {
    const pending = journalTemplate;
    journalTemplate = undefined;
    pending?.resolve(answers);
  }

  function openJournalCalendar() {
    if (!model.vault || model.busy || journalRunning) return;
    journalMonth = activeJournalDate ?? new Date();
    return showModal('journal-calendar');
  }

  function setSidebarJournalMonth(date: Date) {
    dockJournalMonth = { project: vaultKey, date };
  }

  async function showJournalSidebar(date?: Date) {
    const vault = model.vault;
    if (!vault || model.busy) return;
    if (distractionFree) await leaveDistractionFree();
    if (model.vault !== vault || distractionFree) return;
    if (date) setSidebarJournalMonth(date);
    showSidebar('calendar');
    await tick();
    focusSidebarTab();
  }

  function dockJournalCalendar() {
    closeModal();
    return showJournalSidebar(journalMonth);
  }

  function openSidebarJournalNote(kind: JournalKind, date: Date) {
    return runJournalNote(kind, date, true);
  }

  function openCalendarNote(kind: JournalKind, date: Date) {
    if (!model.vault || model.busy || journalRunning) return;
    closeModal();
    return runJournalNote(kind, date);
  }

  function openJournalDate() {
    journalDateKind = currentJournalKind ?? 'daily';
    return showModal('journal-date');
  }

  function submitJournalDate(event: SubmitEvent) {
    event.preventDefault();
    const date = parseJournalDate(newTitle, journalDateKind);
    if (!date) {
      modalError = t("Enter a valid date such as {example}, yesterday, or in 2 weeks.", { example: journalDateExamples[journalDateKind] });
      return;
    }
    return openCalendarNote(journalDateKind, date);
  }

  function stepJournalNote(kind: JournalKind, direction: -1 | 1) {
    const date = journalDates.get(kind);
    if (!date) return;
    const target = shiftJournalDate(kind, date, direction);
    if (target.getFullYear() < 1 || target.getFullYear() > 9999) {
      notify(t('That date is outside the supported journal range.'));
      return;
    }
    return runJournalNote(kind, target);
  }

  async function runJournalNote(kind: JournalKind, day = new Date(), fromSidebar = false) {
    try {
      const vault = model.vault;
      const index = focusedPane;
      const path = await performJournalAction(kind, day);
      if (!fromSidebar || !path || model.vault !== vault || focusedPane !== index || activePath !== path) return;
      if (drawer === 'details') drawer = undefined;
      await tick();
      if (!currentModal && focusedPane === index && activePath === path) focusNotePane(index);
    }
    catch (error) { uiError = message(error); }
  }

  function journalTemplatePath(kind: JournalKind) {
    const expected = `${templateFolder}/${journalLabels[kind]}.md`;
    return builtInSettings.journal[kind].template || (availableTemplates.includes(expected)
      ? expected : availableTemplates.find((path) => path.toLowerCase() === expected.toLowerCase()));
  }

  async function performJournalAction(kind: JournalKind, day: Date, append?: string,
    mcp?: { active: () => boolean; check: (path: string) => Promise<void>; onFields: () => void }) {
    const vault = model.vault;
    const index = focusedPane;
    const ui = paneUI[index];
    if (!vault || model.busy || journalRunning) return;
    const ready = () => model.vault === vault && !model.busy && !model.managingFiles && !settingsTransferBusy
      && (!currentModal || Boolean(mcp && currentModal === 'local-mcp'));
    journalRunning = true;
    try {
      if (!mcp && lastGrant !== vault) {
        const accepted = await confirm(t("Let Daily Notes open, create, and append to journal notes in “{project}” until you switch projects or quit?", { project: vault.name }), {
          title: t('Grant project access'), kind: 'info', okLabel: t('Allow'), cancelLabel: t('Deny'),
        });
        if (!accepted || model.vault !== vault) return;
        lastGrant = vault;
      }
      const { prepareJournalNote } = await dailyNote.load();
      if (!ready()) return;
      const location = builtInSettings.journal[kind];
      if (mcp) {
        const expected = journalNote(kind, day, location).path;
        const existing = model.entries.find(({ path, kind }) => kind === 'note' && path === expected)
          ?? model.entries.find(({ path, kind }) => kind === 'note' && path.toLowerCase() === expected.toLowerCase());
        await mcp.check(existing?.path ?? expected);
      }
      const path = journalTemplatePath(kind);
      const { notes } = model.pluginContext(dailyNote.manifest.permissions, async (path) => {
        if (paneUI[index] === ui && await openFileTab(path, index)) {
          ui.reset();
          if (panes[index]?.view === 'read') setView('live');
        }
      });
      let cursor: number | undefined;
      let preservedCommands: number | undefined;
      const target = await prepareJournalNote(notes, kind, day,
        path ? async (read, _, date) => {
          const markdown = await expandTemplate(path, async name => sharedTemplates.get(name) ?? read(name), availableTemplates, templateFolder);
          if (!ready()) return;
          const answers = templateFields(markdown).length ? await new Promise<TemplateAnswers | undefined>((resolve) => {
            mcp?.onFields();
            journalTemplate = { kind, markdown, resolve };
            void showModal('daily-template');
          }) : new Map<string, string>();
          if (answers) {
            const rendered = renderTemplate(markdown, journalNote(kind, day, location).path, answers, { date });
            ({ cursor, preservedCommands } = rendered);
            return rendered.markdown;
          }
        } : undefined, location,
      );
      if (!target || !ready()) return;
      const initial = target.markdown !== undefined && !path ? model.newNoteMarkdown(target.markdown, mcp ? day : undefined) : target.markdown;
      if (mcp) {
        await mcp.check(target.path);
        if (!mcp.active()) throw new Error(t('MCP project access ended.'));
      }
      if (append !== undefined) await model.appendToNote(vault, target.path, append, { initial });
      else {
        if (initial !== undefined) {
          if (mcp) await model.createMcpDraft(vault, async () => {
            await mcp.check(target.path);
            return { path: target.path, markdown: initial };
          }, mcp.active, true);
          else await notes.create(target.path, initial);
        }
        await notes.open(target.path);
        if (target.markdown !== undefined && cursor !== undefined && paneUI[index] === ui && focusedPane === index) {
          await placeNoteCursor(target.path, cursor, vault);
        }
      }
      if (!notifyTemplateWarning(preservedCommands) && append !== undefined) notify(t("Appended to {path}", { path: target.path }));
      return target.path;
    } finally { journalRunning = false; }
  }

  function openAppendNote(kind?: JournalKind) {
    const vault = model.vault;
    if (!vault || model.busy || (kind && journalRunning)) return;
    const origin = { vault, pane: focusedPane, path: activeItem };
    const selected = view === 'read' ? undefined : activeEditor?.sourceSelection();
    const text = selected?.note.slice(selected.selection.from, selected.selection.to) ?? '';
    const open = (destination: AppendDestination) => {
      if (model.vault !== vault) return;
      appendTarget = { origin, destination };
      appendText = text;
      appendHeading = -1;
      appendSource = undefined;
      appendHeadingsLoading = false;
      const shown = showModal('append-note');
      if (typeof destination === 'object') void refreshAppendHeadings();
      return shown;
    };
    if (kind) return open(kind);
    return chooseProjectNote(t('Choose a note to append to'), (path) => open({ path }));
  }

  async function refreshAppendHeadings() {
    const target = appendTarget;
    if (!target || typeof target.destination !== 'object' || appendHeadingsLoading) return;
    const path = target.destination.path;
    appendSource = undefined;
    appendHeading = -1;
    appendHeadingsLoading = true;
    modalError = '';
    try {
      const document = model.documents.get(path);
      const source = document?.dirty ? document.draft : await target.origin.vault.readNote(path);
      if (appendTarget === target) appendSource = source;
    } catch (error) {
      if (appendTarget === target) modalError = message(error);
    } finally {
      if (appendTarget === target) appendHeadingsLoading = false;
    }
  }

  async function submitAppendNote(event: SubmitEvent) {
    event.preventDefault();
    const target = appendTarget;
    const text = appendText;
    if (!target || model.busy || !text.trim()) return;
    const { origin, destination } = target;
    if (model.vault !== origin.vault) {
      modalError = t('The active project changed.');
      return;
    }
    modalError = '';
    const journal = typeof destination === 'string';
    if (journal) closeModal();
    let path: string | undefined;
    let issue = '';
    try {
      if (journal) path = await performJournalAction(destination, new Date(), text);
      else {
        const heading = appendHeading < 0 || appendSource === undefined ? undefined : { index: appendHeading, source: appendSource };
        await model.appendToNote(origin.vault, destination.path, text, { heading });
        path = destination.path;
      }
    } catch (error) { issue = message(error); }
    if (!path) {
      if (journal && !currentModal && model.vault === origin.vault) {
        appendTarget = target;
        appendText = text;
        await showModal('append-note');
      }
      if (appendTarget === target) modalError = issue;
      else if (issue) uiError = issue;
      return;
    }
    if (appendTarget === target) closeModal();
    if (!journal) notify(t("Appended to {path}", { path }));
    await tick();
    if (!currentModal && focusedPane === origin.pane && activeItem === origin.path && model.vault === origin.vault) focusNotePane(origin.pane);
  }

  function toggleCleanPaste() {
    cleanPasteEnabled = !cleanPasteEnabled;
    saveEnabledPreference(cleanPasteKey, cleanPasteEnabled);
    notify(cleanPasteEnabled ? t('Clean Paste enabled') : t('Clean Paste disabled'));
  }

  function setShowPasteOptions(enabled: boolean) {
    showPasteOptions = enabled;
    if (!saveActiveProjectSettings('showPasteOptions')) saveEnabledPreference(pasteOptionsStorageKey, enabled);
  }

  function loadEnabledPreference(key: string, fallback = false) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value === 'true';
    } catch { return fallback; }
  }

  function saveEnabledPreference(key: string, enabled: boolean) {
    try { localStorage.setItem(key, String(enabled)); }
    catch { /* Keep the setting for this session. */ }
  }

  function toggleMarkdownLint() {
    const enabled = !markdownLint;
    if (writingDefaults.enabled) writingDefaults.edit('markdownLint', enabled);
    else {
      deviceMarkdownLint = enabled;
      saveEnabledPreference(markdownLintKey, enabled);
    }
    notify(markdownLint ? t('Markdown linting enabled') : t('Markdown linting disabled'));
  }

  function refreshWritingDefaults(force = false) {
    if (syncBeta && !networkSettings.offline && !document.hidden) void writingDefaults.refresh(force);
  }

  $effect(() => { refreshWritingDefaults(); });

  function setMarkdownFormatOptions(options: MarkdownFormatOptions) {
    markdownFormatOptions = options;
    saveMarkdownFormatOptions(options);
  }

  function openMarkdownFormatting(scope: 'selection' | 'project' = 'selection') {
    const vault = model.vault;
    const paths = scope === 'project' ? model.notes.map(({ path }) => path)
      : selectedFiles?.size ? selectedMarkdownPaths : activePath ? [activePath] : [];
    if (!vault || !paths.length || model.busy || settingsTransferBusy) return;
    formatTarget = { vault, paths };
    return showModal('format-markdown');
  }

  function openFindReplace(index = focusedPane) {
    if (model.busy || settingsTransferBusy || !model.notes.length) return false;
    const path = panes[index]?.active;
    const document = path ? model.documents.get(path) : undefined;
    const selection = paneUI[index]?.editor?.sourceSelection();
    const text = selection?.note.slice(selection.selection.from, selection.selection.to) ?? '';
    findReplaceTarget = { pane: index, note: document, text: /[\r\n]/u.test(text) ? '' : text,
      startAt: selection?.selection.from ?? 0, vault: model.vault };
    return showModal('find-replace');
  }

  async function replaceInCurrentNote(target: NonNullable<typeof findReplaceTarget>, source: string,
    edits: TextReplacement[]) {
    const { note: document, pane, vault } = target;
    const current = () => currentModal === 'find-replace' && findReplaceTarget === target && model.vault === vault && !model.busy &&
      document && panes[pane]?.active === document.active && model.documents.get(document.active) === document && document.draft === source;
    if (!current()) throw new Error(t('The current note changed. Open Find and Replace again.'));
    if ((panes[pane].view ?? layout.view) === 'read') {
      await loadEditor();
      if (!current()) throw new Error(t('The current note changed. Open Find and Replace again.'));
      setPane(pane, { ...panes[pane], view: 'source' });
      await tick();
    }
    if (!current() || !paneUI[pane].editor?.applySourceEdits(edits, source,
      edits[0].from + edits[0].insert.length)) throw new Error(t('The note changed or its editor is still opening. Try again.'));
  }

  function openFindMatch(target: NonNullable<typeof findReplaceTarget>, path: string, match: SearchMatch) {
    if (model.vault !== target.vault) return;
    closeModal();
    return openSearchResult(path, match, target.pane);
  }

  function applyPasteTransforms(input: PasteContext) {
    const project = vaultKey;
    const vault = model.vault;
    const markdown = cleanPasteEnabled ? cleanPaste.paste(input) : input.markdown;
    return project && hasCommunityPasteTransform ? community.paste({ ...input, markdown }, project, () => vault === model.vault) : markdown;
  }

  type CommunityWorkspace = Awaited<ReturnType<CommunityHostContext['workspace']['getContext']>>;
  type PluginTarget = { path: string; useSelection: boolean; menu?: PluginMenuSurface; targetView?: string };
  async function applyPluginLayout(action: PluginLayoutAction, plugin: InstalledPlugin, active: () => boolean, canRead: () => boolean) {
    if (!active() || model.busy || typeof action !== 'object' || action === null) throw new Error(t('The workspace is unavailable.'));
    if (action.type === 'split') {
      if (action.direction !== 'horizontal' && action.direction !== 'vertical') throw new Error(t('Choose a split direction.'));
      if (panes.length <= 2) await splitNotePanes(action.direction === 'horizontal' ? 'columns' : 'rows');
      return;
    }
    if (!('pane' in action) || !Number.isInteger(action.pane) || !panes[action.pane]) throw new Error(t('Choose an open pane.'));
    const index = action.pane;
    const current = panes[index];
    if (action.type === 'focus') {
      focusedPane = index;
      await tick();
      if (active() && !currentModal) focusNotePane(index);
      return;
    }
    if (action.type === 'view') {
      if (!setPluginPaneView(index, action.view)) throw new Error(t('Choose a Markdown view.'));
      return;
    }
    if (typeof action.path !== 'string') throw new Error(t('Choose a project path or a declared plugin view.'));
    const permitted = action.path.startsWith(pluginTabPrefix)
      ? action.path.startsWith(`${pluginTabPrefix}${plugin.manifest.id}/`) && communityTabs.has(action.path)
      : canRead() && safeRelative(action.path) && model.entries.some(({ path, kind }) => path === action.path && kind !== 'folder');
    if (!permitted) throw new Error(t('The tab is unavailable to this plugin.'));
    switch (action.type) {
      case 'open':
        if (!await openFileTab(action.path, index)) throw new Error(t('Could not open the tab.'));
        break;
      case 'close':
        if (!await activateTabs(closeTab(current, action.path), index)) throw new Error(t('Could not close the tab.'));
        break;
      case 'move': {
        const destination = panes[action.to];
        if (!Number.isInteger(action.to) || !destination || action.to === index) throw new Error(t('Choose a different open pane.'));
        if (!await movePluginTab(action.path, index, action.to)) throw new Error(t('Could not move the tab.'));
        break;
      }
      default: throw new Error(t('Unknown workspace action.'));
    }
  }

  function trustedProjectAccess(vault: DesktopVault, owner: string, active: () => boolean,
    dispose: (cleanup: PluginCleanup) => PluginCleanup, signal: AbortSignal, grants: readonly PluginPermission[], measure: MeasurePluginCallback):
    Pick<TrustedPluginContextV15, 'notes' | 'journal' | 'projectFiles' | 'conversion'> & {
      captureEditor: NonNullable<TrustedPluginContextV15['editor']['capture']>;
      visualWorkspace(): VisualWorkspaceAccess;
      projectGit(): ProjectGitAccess;
    } {
    const check = (permission: PluginPermission) => {
      if (!active() || !grants.includes(permission)) throw new Error(t("This operation needs {permission} in the current project.", { permission }));
    };
    const { notes } = model.pluginContext(grants, async () => {}, { active, signal, trusted: true });
    const watch = <T,>(read: () => T, listen: (value: T) => void) => {
      check('vault:read');
      return dispose($effect.root(() => {
        $effect(() => {
          if (!active()) return;
          const value = read();
          untrack(() => {
            try { measure('Project watch callback', () => listen(value), true); }
            catch (error) { community.record(owner, 'error', message(error)); }
          });
        });
      }));
    };
    return {
      projectFiles: pluginProjectFiles(model, vault, signal, check),
      conversion: pluginConversion(signal),
      visualWorkspace: () => visualWorkspaceAccess(model, vault, signal, watch, check, dispose, () => ({
        colors: trustedPlugins.graphColors, layouts: trustedPlugins.graphLayouts,
        hardwareAcceleration: graphicsAcceleration && performanceSettings.graphAcceleration,
      }), refresh, openFileTab, showTag, (graph) => {
        const target = { kind: 'graph' as const, ...graph };
        if (!bookmarkIds.has(bookmarkId(target))) toggleBookmark(target);
        else notify(t('Graph is already bookmarked.'));
      }, (listen) => {
        check('vault:read');
        const linked = (from: string, to: string) => {
          if (!active() || model.vault !== vault) return;
          try { measure('Note link callback', () => listen(from, to), true); }
          catch (error) { community.record(owner, 'error', message(error)); }
        };
        noteLinkListeners.add(linked);
        return dispose(() => { noteLinkListeners.delete(linked); });
      }),
      projectGit: () => projectGitAccess(model, vault, active, grants, watch, async (path) => {
        if (path !== activePath || model.busy || !note) return false;
        if (!await note.flush()) throw new Error(t('Resolve unsaved note changes before opening the diff.'));
        return model.vault === vault && path === activePath;
      }, reconcileTabs),
      captureEditor: (index) => {
        check('editor:read');
        const path = panes[index]?.active;
        const editor = paneUI[index]?.editor;
        const current = () => active() && !model.busy && !settingsTransferBusy && !paneUI[index]?.blockFocus && panes[index]?.active === path
          && (panes[index]?.view ?? layout.view) !== 'read' && paneUI[index]?.editor === editor;
        const selection = path && isMarkdown(path) && current() ? editor?.pluginSelections() : undefined;
        if (!path || !selection) return null;
        return {
          path, markdown: selection.text(0, selection.length), mainIndex: selection.mainIndex,
          ranges: selection.ranges.map(({ anchor, head }) => ({ anchor, head })),
          apply: (changes, ranges) => {
            check('editor:write');
            if (!current() || !selection.transact(changes, ranges)) return false;
            void tick().then(() => { if (current() && !pluginModal) editor?.focus(); });
            return true;
          },
        };
      },
      notes: {
        read: notes.read, create: notes.create, update: notes.update,
        links: async (path, source) => {
          check('vault:read');
          const links = await pluginLinkPositions(source, path, model.resolver);
          check('vault:read');
          return links;
        },
        open: async (path) => {
          check('vault:read');
          await vault.checkPluginNotePath(path, false, active);
          return active() && openFileTab(path);
        },
        merge: (path, transform, operation) => {
          check('vault:read');
          check('vault:write');
          check('vault:modify');
          check('vault:background-write');
          return withPluginSignal(signal, operation, (live) => model.mergePluginNote(vault, path, transform, live));
        },
        recentChanges: async () => {
          check('vault:read');
          const changes = await model.recovery.recentNoteChanges(vault.root);
          check('vault:read');
          return changes;
        },
        registerLibrary: (data) => {
          check('vault:read');
          if (library && library.owner !== owner) throw new Error(t('Another plugin has already registered a library.'));
          if (Object.entries(data.templates).some(([name, text]) => !safeRelative(name) || !isMarkdown(name) || typeof text !== 'string')) {
            throw new Error(t('Invalid template path.'));
          }
          const overrides = localStorage.getItem('lode.library-overrides.v1:' + vaultKey);
          const defaults = data.settings ? decodeProjectSettings(encodeProjectSettings(overrides ? JSON.parse(overrides) : {}, data.settings)) : undefined;
          const previous = library;
          library = { owner, data: structuredClone(data), defaults };
          const registered = library.data;
          if ((previous?.defaults || defaults) && !projectSettings && !useProfileSettings) applyProjectSettings(defaults);
          return dispose(() => {
            if (library?.data !== registered) return;
            library = undefined;
            if (defaults && !projectSettings && !useProfileSettings && model.vault === vault) applyProjectSettings();
          });
        },
        watchIndex: (listen) => watch(() => ({
          notes: model.notes.map(({ path }) => ({ path, title: noteTitle(path) })),
          documents: model.searchCorpus.flatMap(({ path, source }) =>
            isMarkdown(path) && source !== undefined ? [{ path, source }] : []),
          indexing: model.indexing, skipped: model.indexMisses,
        }), listen),
        watchTags: (listen) => watch(() => [...model.tagIndex].map(([key, { name, paths }]) =>
          ({ key, name, paths: [...paths] })), listen),
        refresh: async () => {
          check('vault:read');
          await refresh();
          check('vault:read');
          if (model.error) throw new Error(model.error);
        },
        openAt: async (path, { from, to, anchor = '', anchorOffset = 0 }) => {
          check('vault:read');
          await vault.checkPluginNotePath(path, false, active);
          check('vault:read');
          if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from) {
            throw new Error(t('Choose a valid note range.'));
          }
          await openSearchResult(path, { from, to, anchor, anchorOffset, line: 0, text: '', before: '', after: '' });
        },
      },
      journal: {
        currentDate: () => {
          check('vault:read');
          return journalDates.get('daily') ?? journalDates.get('weekly');
        },
        open: async (kind, date) => {
          check('vault:read');
          check('vault:write');
          if ((kind !== 'daily' && kind !== 'weekly') || !(date instanceof Date) ||
            !Number.isFinite(date.getTime()) || date.getFullYear() < 1 || date.getFullYear() > 9999) throw new Error(t('Choose a valid journal date.'));
          if (!model.busy && !journalRunning) await runJournalNote(kind, date);
        },
      },
    };
  }

  function communityHost(plugin: InstalledPlugin, project: string, scope: { active: () => boolean; signal: AbortSignal },
    open: (path: string) => Promise<void>, source: CommunityWorkspace['source'],
    target?: PluginTarget): CheckedCommunityHost {
    const { signal } = scope;
    const permissions = community.permissions(plugin, project);
    const active = () => scope.active() && community.permissions(plugin, project).join(',') === permissions.join(',');
    const allowed = (permission: PluginPermission) => active() && permissions.includes(permission);
    const check = (permission: PluginPermission) => {
      if (!allowed(permission)) throw new Error(t("This operation needs {permission} in the current project.", { permission }));
    };
    const vault = model.vault!;
    const activeNote = attachment ? null : activePath || null;
    const targetIsFolder = target?.menu === 'folder'
      || (target?.menu === 'file-tree' && model.entries.some(({ path, kind }) => path === target.path && kind === 'folder'));
    const targetNote = target ? isMarkdown(target.path) && !targetIsFolder ? target.path : null : activeNote;
    const workspaceContext: CommunityWorkspace | undefined = permissions.includes('vault:read') ? {
      source, activeNote, targetNote, view: activeNote ? view : null, indexing: model.indexing, targetPath: target?.path ?? activeNote,
      menu: target?.menu ?? null, targetView: target?.targetView,
      openNotes: [...new Set(panes.flatMap((pane) => pane.tabs.map(({ path }) => path).filter(isMarkdown)))],
    } : undefined;
    const editor = source !== 'lifecycle' && (permissions.includes('editor:read') || permissions.includes('editor:write'))
      && activeNote && targetNote === activeNote && target?.useSelection !== false && view !== 'read' ? activeEditor : undefined;
    const selection = editor?.pluginSelection();
    const selections = editor?.pluginSelections();
    const editorCurrent = () => !model.busy && !settingsTransferBusy && !attachment && view !== 'read'
      && activePath === activeNote && activeEditor === editor;
    const vaultContext = model.pluginContext(permissions.filter((permission) =>
      permission !== 'app:trusted' && !platformPluginPermissions.includes(permission)), open, { ...scope, active });
    let stream: Awaited<ReturnType<typeof vault.stagePluginAttachment>> | undefined;
    let streamWork: Promise<unknown> = Promise.resolve();
    signal.addEventListener('abort', () => {
      void streamWork.catch(() => {}).then(() => stream?.cancel()).catch(() => {});
    }, { once: true });
    const attachmentActive = (write: boolean) => () => allowed(write ? 'attachments:write' : 'attachments:read');
    const filePermission = (kind: 'attachment' | 'folder' | 'note') => kind === 'attachment' ? 'attachments:write'
      : kind === 'folder' ? 'folders:write' : 'vault:modify';
    const relocate = async (kind: 'attachment' | 'folder' | 'note', path: string, to: string) => {
      const permission = filePermission(kind);
      check(permission);
      await relocateVaultPaths(new Map([[path, to]]), false, { kind, active: () => allowed(permission), journal: true });
    };
    const search = async (options: PluginSearchOptions = {}) => {
      check('vault:read');
      const attachmentAccess = allowed('attachments:read');
      if (attachmentAccess && (options.scope === 'attachments' || options.scope === 'all')) attachmentSearchProject = vault;
      const page = await model.pluginSearchPage(options, signal, attachmentAccess);
      check('vault:read');
      if (options.scope && options.scope !== 'notes') check('attachments:read');
      return page;
    };
    const queryKey = (id: string) => `${plugin.manifest.id}:${id}`;
    let requestedView: { panel: PluginPanelContribution; asDialog: boolean; initialState?: string } | undefined;
    const requestView = (id: string, asDialog: boolean, initialState?: string) => {
      const panel = plugin.manifest.panels?.find((entry) => entry.id === id);
      if (!active() || !panel) throw new Error(t('Choose a declared view.'));
      requestedView = { panel, asDialog, initialState };
    };
    const history = async (redo: boolean) => {
      check('vault:modify');
      const title = await model.undoVaultChange(redo, () => check('vault:modify'), () => check('attachments:write'),
        () => check('folders:write'), retargetVaultPaths);
      await reconcileTabs();
      return title ?? null;
    };
    return {
      [communityGrantCheck]: allowed,
      [communityAfterHook]: async () => {
        if (requestedView && active()) await openCommunityPanel(plugin, requestedView.panel, requestedView.asDialog, requestedView.initialState);
      },
      ...vaultContext,
      workspace: {
        getContext: async () => {
          check('vault:read');
          if (!workspaceContext) throw new Error(t('Workspace context requires project read access.'));
          return workspaceContext;
        },
        openView: async (id) => requestView(id, false),
        openDialog: async (id) => requestView(id, true),
        openModal: async (id, initialState) => requestView(id, true, initialState ?? undefined),
        layout: async () => {
          check('workspace:layout');
          const visible = (path: string) => path.startsWith(`${pluginTabPrefix}${plugin.manifest.id}/`)
            || (!path.startsWith(pluginTabPrefix) && allowed('vault:read'));
          return {
            direction: layout.noteSplitDirection === 'rows' ? 'vertical' : 'horizontal',
            focusedPane,
            panes: panes.map((pane) => ({ active: visible(pane.active) ? pane.active || null : null,
              tabs: pane.tabs.filter(({ path }) => visible(path)).map(({ path, pinned }) => ({ path, pinned: !!pinned })),
              view: pane.view ?? layout.view })),
          };
        },
        apply: (action) => applyPluginLayout(action, plugin, () => allowed('workspace:layout'), () => allowed('vault:read')),
      },
      editor: {
        selection: async () => {
          check('editor:read');
          if (!activeNote || !selection) return null;
          const { from, to } = selection;
          const limit = 256 * 1024;
          if (to - from > limit) throw new Error(t('The selection exceeds the plugin read limit.'));
          const text = selection.text();
          if (utf8Size(text) > limit) throw new Error(t('The selection exceeds the plugin read limit.'));
          return { path: activeNote, from, to, text };
        },
        replaceSelection: async (markdown) => {
          check('editor:write');
          if (!selection || !editorCurrent() || !selection.replace(markdown)) {
            throw new Error(t('The original editor selection is unavailable or changed. Run the plugin again.'));
          }
        },
        selections: async () => {
          check('editor:read');
          if (!selections || !activeNote) return null;
          if (selections.ranges.length > 64 || selections.ranges.reduce((size, range) => size + range.to - range.from, 0) > 256 * 1024) {
            throw new Error(t('Too many selections or too much selected text.'));
          }
          const ranges = selections.ranges.map(({ from, to }) => ({ from, to, path: activeNote, text: selections.text(from, to) }));
          if (ranges.reduce((size, range) => size + utf8Size(range.text), 0) > 256 * 1024) throw new Error(t('Too much selected text.'));
          return { ranges, mainIndex: selections.mainIndex };
        },
        transact: async (changes) => {
          check('editor:write');
          if (!selections || !editorCurrent() || !selections.transact(changes)) throw new Error(t('The editor changed. Run the plugin again.'));
        },
        snapshot: async () => {
          check('editor:read');
          if (!selections || !activeNote) return null;
          const limit = 256 * 1024;
          if (selections.length > limit || selections.ranges.length > 64) throw new Error(t('The editor snapshot exceeds the plugin read limit.'));
          const markdown = selections.text(0, selections.length);
          if (utf8Size(markdown) > limit) throw new Error(t('The editor snapshot exceeds the plugin read limit.'));
          return { path: activeNote, markdown, mainIndex: selections.mainIndex,
            ranges: selections.ranges.map(({ anchor, head }) => ({ anchor, head })) };
        },
        applyTransaction: async (changes, result) => {
          check('editor:write');
          if (!selections || !editorCurrent() || !selections.transact(changes, result)) {
            throw new Error(t('The editor changed. Run the plugin again.'));
          }
        },
      },
      attachments: {
        ...vaultContext.attachments,
        readChunk: async (path, offset = 0, length = 512 * 1024, version) => {
          check('attachments:read');
          const { bytes, ...result } = await vault.readPluginAttachmentChunk(path, offset, length, version ?? null, attachmentActive(false));
          check('attachments:read');
          return { ...result, data: pluginBase64(bytes) };
        },
        beginWrite: async (path, expectedVersion) => {
          check('attachments:write');
          if (expectedVersion != null) check('attachments:read');
          if (stream) throw new Error(t('Finish the current attachment before opening another.'));
          const work = vault.stagePluginAttachment(path, expectedVersion ?? null, attachmentActive(true)).then((staged) => { stream = staged; });
          streamWork = work;
          await work;
        },
        writeChunk: async (data) => {
          check('attachments:write');
          if (!stream) throw new Error(t('Start an attachment write first.'));
          const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
          if (bytes.length > 512 * 1024) throw new Error(t('An attachment chunk cannot exceed 512 KiB.'));
          const work = stream.write(bytes);
          streamWork = work;
          try { await work; }
          catch (error) { await stream.cancel(); stream = undefined; throw error; }
        },
        finishWrite: async () => {
          check('attachments:write');
          if (!stream) throw new Error(t('Start an attachment write first.'));
          const work = model.finishPluginAttachment(vault, stream, attachmentActive(true));
          streamWork = work;
          try { await work; }
          finally { await stream.cancel(); stream = undefined; }
        },
        move: (path, to) => relocate('attachment', path, to),
      },
      folders: {
        page: async (offset = 0, size = 100) => {
          check('vault:read');
          return model.entries.filter(({ kind }) => kind === 'folder').slice(offset, offset + size).map(({ path }) => ({ path }));
        },
        create: async (path) => { check('folders:write'); await model.createFolder(path, { active: () => allowed('folders:write') }); },
        move: (path, to) => relocate('folder', path, to),
      },
      files: {
        stat: async (path) => {
          check('vault:read');
          if (!safeRelative(path)) throw new Error(t('Choose a project-relative path.'));
          const entry = model.entries.find((entry) => entry.path === path);
          if (!entry) return null;
          const { size: _size, ...info } = await vault.pluginFileInfo(path, entry.kind, () => allowed('vault:read'));
          return info;
        },
        list: async (folder = '', offset = 0, limit = 100) => {
          check('vault:read');
          if (folder) await vault.checkPluginPath(folder, 'folder', 'exists', () => allowed('vault:read'));
          return model.entries.filter(({ path }) => parentPath(path) === folder).slice(offset, offset + limit);
        },
        move: async (path, to) => {
          check('vault:modify');
          const entry = model.entries.find((entry) => entry.path === path);
          if (!entry) throw new Error(t('Choose an existing project entry.'));
          await relocate(entry.kind, path, to);
        },
        trash: async (path) => {
          check('vault:modify');
          const entry = model.entries.find((entry) => entry.path === path);
          if (!entry) throw new Error(t('Choose an existing project entry.'));
          const id = await model.trashPluginEntry(path, entry.kind, () => allowed('vault:modify') && allowed(filePermission(entry.kind)));
          await reconcileTabs();
          return id;
        },
        restore: async (id) => {
          check('vault:modify');
          return model.restorePluginEntry(id, (kind) => allowed('vault:modify') && allowed(filePermission(kind)));
        },
        restoreTo: async (id, destination) => {
          check('vault:modify');
          return model.restorePluginEntry(id, (kind) => allowed('vault:modify') && allowed(filePermission(kind)), destination);
        },
        changes: async (after) => {
          check('vault:read');
          return model.recovery.pluginFiles(vault.root, after ?? undefined);
        },
      },
      bases: {
        query: (path, name, offset = 0, limit = 20) => {
          check('vault:read');
          return queryPluginBase(model, signal, path, name ?? null, offset, limit, () => allowed('vault:read'), () => trustedPlugins.baseFunctions);
        },
      },
      graph: {
        neighborhood: vaultContext.notes.graph,
        page: async (offset = 0, limit = 20) => {
          check('vault:read');
          return pluginGraphPage(model, offset, limit);
        },
      },
      jobs: pluginJobs(project, plugin.manifest.id, plugin.sha256, plugin.manifest.jobs ?? [], () => allowed('process:run')),
      transfers: pluginTransfers.operations(vault, `${project}:${plugin.manifest.id}:${plugin.sha256}`,
        () => model.vault === vault && community.hasPermission(plugin, project, 'attachments:write'),
        () => community.hasPermission(plugin, project, 'attachments:read'),
        (stage, current) => model.finishPluginAttachment(vault, stage, () => current() && allowed('attachments:write'))),
      process: {
        schedule: async (...args) => community.schedule(plugin, project, args[0], args[1], args[2] ?? false),
        cancel: async (id) => community.cancelTimer(plugin, id),
      },
      network: { request: async () => { throw new Error(t('Network requests use the native adapter.')); } },
      history: { undo: () => history(false), redo: () => history(true) },
      search: {
        page: search,
        subscribe: async (id, options = {}) => {
          check('vault:read');
          if (!plugin.manifest.queries?.includes(id)) throw new Error(t('Declare the query ID in the plugin manifest.'));
          pluginSearchOptions(options);
          if (options.scope !== undefined && !['notes', 'attachments', 'all'].includes(options.scope)) throw new Error(t('Unknown search scope.'));
          if (options.scope && options.scope !== 'notes') {
            check('attachments:read');
            attachmentSearchProject = vault;
          }
          const key = queryKey(id);
          const previous = pluginQueries.get(key);
          if (previous?.vault === vault && previous.plugin.sha256 === plugin.sha256 && JSON.stringify(previous.options) === JSON.stringify(options)) return;
          pluginQueries = new Map(pluginQueries).set(key, { vault, plugin, id, options });
        },
        unsubscribe: async (id) => {
          check('vault:read');
          const next = new Map(pluginQueries);
          if (next.delete(queryKey(id))) pluginQueries = next;
        },
      },
      plugins: { call: (id, endpoint, data) => community.callService(plugin, project, id, endpoint, data, () => allowed('plugins:call')),
        resolve: async (id) => community.resolve(project, id) },
      storage: communityProjectStorage(plugin, project, active),
      notice: async (text) => { if (active()) notify(text); },
      log: async (level, text) => { if (active()) community.record(plugin.manifest.id, level, text); },
    };
  }

  async function runLifecycle(plugin: InstalledPlugin, vault: NonNullable<typeof model.vault>, event: PluginEvent, current = () => true) {
    if (!plugin.manifest.events?.includes(event.type)) return false;
    const project = vault.root;
    const abort = new AbortController();
    const active = () => current() && !abort.signal.aborted && model.vault === vault
      && community.hasPermission(plugin, project, event.type === 'timer' || event.type === 'job' ? 'process:run' : 'vault:read')
      && (event.type !== 'sync' || community.hasPermission(plugin, project, 'sync:events'));
    if (!active()) return false;
    const timer = setTimeout(() => abort.abort(), 5000);
    const context = communityHost(plugin, project, { active, signal: abort.signal }, async () => {}, 'lifecycle',
      'path' in event && event.path ? { path: event.path, useSelection: false } : undefined);
    try { await community.run(plugin, { kind: 'event', event }, active, context); return active(); }
    catch { return false; }
    finally { clearTimeout(timer); abort.abort(); }
  }

  function openTerminal(plugin: InstalledPlugin, folder?: string) {
    const vault = model.vault;
    if (!terminalAvailable || !vault || vault.synced || model.busy || settingsTransferBusy || currentModal
        || !plugin.official || plugin.manifest.id !== terminalPluginId) return;
    const active = () => model.vault === vault && community.hasPermission(plugin, vault.root, 'terminal:open');
    if (!active()) return;
    terminalTarget = { root: vault.root, folder, sha256: plugin.sha256, active, settings: plugin.settings };
    return showModal('terminal');
  }

  function terminalHereActions(folder: string): ContextAction[] {
    const vault = model.vault;
    if (!terminalAvailable || !vault || vault.synced || settingsTransferBusy) return [];
    const plugin = activeCommunity.find(({ official, manifest }) => official && manifest.id === terminalPluginId);
    return plugin && community.hasPermission(plugin, vault.root, 'terminal:open')
      ? [{ label: t('Open Terminal Here'), run: () => {
        if (model.vault === vault) return openTerminal(plugin, folder);
      } }] : [];
  }

  async function runCommunityCommand(plugin: InstalledPlugin, command: string, target?: PluginTarget, toolbar = false,
    aiMenu?: { initialAction?: string; selection?: string }) {
    const vault = model.vault;
    const project = vaultKey;
    if (!vault || !project || model.busy) return;
    const inProject = () => model.vault === vault && community.canRun(plugin, project);
    if (plugin.manifest.permissions.includes('terminal:open')) {
      if (command === 'open') return openTerminal(plugin);
      return;
    }
    const abort = new AbortController();
    const active = () => !abort.signal.aborted && inProject();
    const timer = setTimeout(() => abort.abort(), 5000);
    const context = communityHost(plugin, project, { active, signal: abort.signal }, (path) => select({ path, kind: 'note' }),
      toolbar ? 'toolbar' : target ? 'note-menu' : 'command', target);
    const folder = target?.menu === 'folder' && hasLodeAiUi(plugin) ? target.path : undefined;
    const path = folder ? '' : target?.path ?? (attachment ? '' : activePath);
    const editor = !folder && path === activePath && view !== 'read' && (!aiMenu || target?.useSelection) ? activeEditor : undefined;
    const editorTarget = editor?.aiTarget();
    const cursor = aiMenu?.selection !== undefined && editorTarget?.selection !== aiMenu.selection ? undefined : editorTarget;
    const selection = aiMenu?.selection ?? ((target?.useSelection ?? true) ? cursor?.selection ?? '' : '');
    let openedAI = false;
    const openAI = async (scope: AiScope) => {
      const mayAsk = () => inProject() && community.hasPermission(plugin, project, 'ai:ask');
      if (!active() || openedAI || model.busy || settingsTransferBusy || currentModal || !mayAsk()) return;
      openedAI = true;
      if (scope === 'selection' && !selection.trim()) throw new Error(t('Select Markdown text in the editor first.'));
      if (scope === 'note' && !path) throw new Error(t('Open or choose a project note first.'));
      const uiPlugin = community.plugins.find(hasLodeAiUi);
      if (!uiPlugin) throw new Error(t('Install or update Lode AI from Official plugins to open the chat.'));
      const uiActive = () => mayAsk() && community.hasPermission(uiPlugin, project, 'ai:ask')
        && community.hasPermission(uiPlugin, project, 'app:trusted');
      if (!uiActive()) throw new Error(t('Enable Lode AI and trusted app access for this project.'));
      const ui = await loadLodeAiUi(uiPlugin, abort.signal, { performance: community.performance, project });
      if (!active() || !uiActive() || currentModal) return;
      const paths = new Set(model.notes.map((entry) => entry.path).filter((candidate) => !folder || pathInFolder(candidate, folder)));
      const canEditHere = () => uiActive() && !model.busy && !settingsTransferBusy && view !== 'read'
        && activePath === path && activeEditor === editor;
      void openTrustedModal({ title: folder ? t('Ask AI about this folder') : t('Ask AI'), mount(root, { signal: dialogSignal, close }) {
        const check = () => {
          dialogSignal.throwIfAborted();
          if (!uiActive()) throw new Error(t('Project access is no longer active.'));
        };
        const checkNote = async (candidate: string, signal: AbortSignal) => {
          check();
          const current = () => uiActive() && !dialogSignal.aborted && !signal.aborted;
          if (!current() || !paths.has(candidate)) throw new Error(folder ? t('Choose a note from this folder.') : t('Choose a note from the active project.'));
          await vault.checkPluginNotePath(candidate, false, current);
        };
        const canApplyEdits = () => uiActive() && model.vault === vault && !dialogSignal.aborted
          && community.hasPermission(uiPlugin, project, 'vault:modify');
        const canRenameAttachment = () => canApplyEdits() && community.hasPermission(uiPlugin, project, 'attachments:write');
        const allowActions = !folder && hasLodeAiUi(plugin) && canApplyEdits();
        const openSource = async (candidate: string, match?: SearchMatch) => {
          check();
          if (!model.entries.some(({ path, kind }) => path === candidate && kind !== 'folder')) {
            throw new Error(t('This source is no longer in the project.'));
          }
          const dialog = pluginDialog;
          if (dialog?.matches(':modal')) {
            dialog.close();
            dialog.classList.add('ai-source-dialog');
            dialog.setAttribute('closedby', 'closerequest');
            dialog.show();
          }
          await openSearchResult(candidate, match);
        };
        const readNote = (candidate: string, operation: AbortSignal) => withPluginSignal(dialogSignal, operation, async (signal) => {
          await checkNote(candidate, signal);
          const limit = 256 * 1024;
          const markdown = model.documents.get(candidate)?.draft ?? await vault.readNoteWithin(candidate, limit, signal);
          signal.throwIfAborted();
          check();
          if (markdown === undefined || utf8Size(markdown) > limit) throw new Error(t('That note is too large. Highlight a smaller selection in the editor.'));
          return markdown;
        });
        return ui.mountChat(root, {
          initialScope: folder ? 'project-search' : scope, initialAction: aiMenu?.initialAction,
          path, folder, selection, selectionFrom: cursor?.from,
          notes: [...paths], active: uiActive, checkNote,
          host: aiConnectionHost(plugin, uiActive, dialogSignal),
          read: readNote,
          search: (term) => { check(); return model.search(term, folder).map((hit) => hit.path).filter((candidate) => paths.has(candidate)); },
          searchAttachments: vault.synced ? undefined : (term, operation) => withPluginSignal(dialogSignal, operation, async (signal) => {
            check();
            attachmentSearchProject = vault;
            await tick();
            await attachmentIndexing;
            const { searchMatchLabel } = await import('./lib/vault-search');
            signal.throwIfAborted();
            check();
            const results = await model.searchAiAttachments(term, folder, signal);
            check();
            return results.flatMap(({ path, matches }) => {
              const match = matches[0];
              if (match?.location?.kind !== 'pdf' && match?.location?.kind !== 'transcript') return [];
              return [{ label: `${path} · ${searchMatchLabel(match, t)}`, markdown: match.before + match.text + match.after,
                open: () => openSource(path, match) }];
            });
          }),
          copy: async (text) => { check(); await navigator.clipboard.writeText(text); notify(t('Copied to clipboard')); },
          insert: editor && cursor ? (text, replaceSelection) => {
            if (!canEditHere() || !editor.insertAiResult(cursor, text, replaceSelection)) return false;
            close();
            editor.focus();
            return true;
          } : undefined,
          reviewInEditor: !mobileApp && editor && cursor && selection ? (text) => {
            if (!canEditHere() || !editor.reviewAiResult(cursor, text, canEditHere)) return false;
            close();
            editor.focus();
            return true;
          } : undefined,
          applyEdits: allowActions ? async (edits) => {
            check();
            if (edits.some(({ path }) => !paths.has(path))) throw new Error(t('Choose a note from the active project.'));
            const { notes } = model.pluginContext(['vault:modify'], async () => {}, { active: canApplyEdits, signal: dialogSignal });
            await notes.editBatch(edits);
          } : undefined,
          actionFiles: allowActions ? () => model.entries.flatMap(({ path, kind }) =>
            (kind === 'note' && paths.has(path) && canApplyEdits()) || (kind === 'attachment' && canRenameAttachment())
              ? [{ path, kind }] : []) : undefined,
          prepareRelocation: allowActions ? (kind, source, destination, operation) =>
            withPluginSignal(dialogSignal, operation, async (signal) => {
              const entry = model.entries.find(({ path, kind }) => path === source && kind !== 'folder');
              if (!entry || entry.kind === 'folder' || (kind === 'move' && entry.kind !== 'note')) {
                throw new Error(t('Choose an existing file or note from this project.'));
              }
              const fileKind = entry.kind;
              const active = fileKind === 'attachment' ? canRenameAttachment : canApplyEdits;
              const live = () => !signal.aborted && active();
              if (!live()) throw new Error(t('Project access is no longer active.'));
              const name = fileName(source);
              const extension = (value: string) => /\.[^.]+$/u.exec(value)?.[0].toLowerCase() ?? '';
              if (kind === 'rename' && extension(name) !== extension(destination)) {
                throw new Error(t('Keep the original file extension when renaming.'));
              }
              const to = kind === 'rename' ? projectFileDestination(source, destination, parentPath(source))
                : projectFileDestination(source, name, destination);
              if (source === to) throw new Error(t('The proposed path is unchanged.'));
              await vault.checkPluginPath(source, fileKind, 'exists', live);
              await vault.checkPluginPath(to, fileKind, 'new', live);
              const expectedSource = fileKind === 'attachment' ? await vault.attachmentIdentity(source, signal)
                : editorText(await readNote(source, signal));
              signal.throwIfAborted();
              return { to, apply: async () => {
                check();
                if (!active() || settingsTransferBusy) throw new Error(t('Project access is no longer active.'));
                await relocateVaultPaths(new Map([[source, to]]), false, { kind: fileKind, active, journal: true, expectedSource });
                if (fileKind === 'note') { paths.delete(source); paths.add(to); }
              } };
            }) : undefined,
          save: async (title, text) => {
            check();
            if (folder) await vault.checkPluginPath(folder, 'folder', 'exists', () => uiActive() && !dialogSignal.aborted);
            check();
            const destination = newNotePath(title, folder ?? parentPath(path));
            await model.createNote(destination, model.newNoteMarkdown(text), folder ? false : undefined);
            if (!uiActive()) return false;
            close();
            await select({ path: destination, kind: 'note' });
            return true;
          },
          openNote: async (candidate, passage) => {
            await checkNote(candidate, dialogSignal);
            const match = passage && { ...passage, to: passage.from + passage.length, line: 0, text: '', before: '', after: '' };
            await openSource(candidate, match);
          },
        });
      } }, uiActive);
    };
    try {
      await community.run(plugin, { kind: 'command', command }, active, {
        ...context, ai: { open: openAI },
      });
    } finally { clearTimeout(timer); abort.abort(); }
  }

  function trustedFileViewer(path: string, searchOwner?: string) {
    if (!model.vault || path.startsWith(pluginTabPrefix)) return;
    const lower = path.toLowerCase();
    return trustedPlugins.fileViewers.find(({ extension, owner, searchOnly, search }) =>
      lower.endsWith('.' + extension) && (searchOwner ? owner === searchOwner && search : !searchOnly));
  }

  function attachmentPluginPanel(path: string) {
    if (!vaultKey || !path || isMarkdown(path) || isBase(path) || isCanvas(path)) return;
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    for (const plugin of activeCommunity) {
      const registration = plugin.manifest.fileViews?.find((view) => view.extension === extension);
      const panel = registration && plugin.manifest.panels?.find((panel) => panel.id === registration.panel);
      if (panel && community.hasPermission(plugin, vaultKey, 'vault:read') && community.hasPermission(plugin, vaultKey, 'attachments:read')
        && model.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) {
        const project = vaultKey;
        return makeCommunityPanel(plugin, panel,
          () => panes.some(({ active }) => active === path) && community.hasPermission(plugin, project, 'attachments:read'), path);
      }
    }
  }

  function basePluginPanel(type: string, path: string, view: string) {
    const [id, panelId] = type.split(':');
    const plugin = activeCommunity.find((plugin) => plugin.manifest.id === id && plugin.manifest.baseViews?.includes(panelId));
    const panel = plugin?.manifest.panels?.find((panel) => panel.id === panelId);
    if (plugin && panel && vaultKey && community.hasPermission(plugin, vaultKey, 'vault:read')) {
      return makeCommunityPanel(plugin, panel, () => panes.some(({ active }) => active === path), path, view);
    }
  }

  function makeCommunityPanel(plugin: InstalledPlugin, panel: PluginPanelContribution, shown: () => boolean, path?: string, targetView?: string, initialState?: string): CommunityPanelSession | undefined {
    const vault = model.vault;
    const project = vaultKey;
    if (!vault || !project) return;
    const persistent = panel.persistent && community.hasPermission(plugin, project, 'storage:project');
    const key = `lode.plugin-view-state:${JSON.stringify([project, plugin.manifest.id, plugin.sha256, panel.id])}`;
    const session: CommunityPanelSession = {
      title: localizePluginLabel(panel.title, !!plugin.official),
      onrender: (started) => community.performance.firstRender(plugin.manifest.id, 'Sandbox', started),
      persistent: !!persistent,
      active: () => model.vault === vault && community.canRun(plugin, project),
      run: async (action, state, values, request) => {
        const { signal } = request;
        const active = () => !signal.aborted && shown() && session.active();
        const timer = setTimeout(() => request.abort(), 5000);
        const context = communityHost(plugin, project, { active, signal }, async (path) => {
          if (!(await openFileTab(path))) throw new Error(t('Could not open the project note.'));
        }, 'panel', path ? { path, useSelection: false, targetView } : undefined);
        try {
          if (action === null && initialState !== undefined) state = initialState;
          else if (action === null && persistent) {
            try { state = localStorage.getItem(key); } catch { /* State remains available while the tab is open. */ }
          }
          const view = await community.run(plugin, { kind: 'panel', panel: panel.id, action, state, values }, active, context);
          if (!view) return null;
          if (view.close && action !== null && currentModal === 'community-panel' && communityPanel === session && active()) {
            closeModal();
            return view;
          }
          if (persistent && active()) {
            try {
              if (view.state === undefined) localStorage.removeItem(key);
              else localStorage.setItem(key, view.state);
            } catch { /* State remains available while the tab is open. */ }
          }
          if (panel.html && community.hasPermission(plugin, project, 'views:html')) return view;
          const { document: _document, ...blocks } = view;
          return blocks;
        }
        finally { clearTimeout(timer); request.abort(); }
      },
    };
    return session;
  }

  async function openCommunityPanel(plugin: InstalledPlugin, panel: PluginPanelContribution, asDialog = false, initialState?: string) {
    if (!vaultKey || model.busy || settingsTransferBusy || !community.canRun(plugin, vaultKey)) return;
    if (!asDialog && panel.dock === 'tab') {
      if (currentModal === 'palette') closeModal();
      await openFileTab(`${pluginTabPrefix}${plugin.manifest.id}/${panel.id}`);
      return;
    }
    if (!asDialog && (panel.dock === 'left' || panel.dock === 'right') && !compact && !singlePane && !focusMode) {
      const current = communityDocks[panel.dock];
      if (current?.plugin === plugin.manifest.id && current.panel === panel.id && current.project === vaultKey) return;
      setCommunityDock(panel.dock, { plugin: plugin.manifest.id, panel: panel.id, project: vaultKey });
      return;
    }
    const session: CommunityPanelSession | undefined = makeCommunityPanel(plugin, panel, () => currentModal === 'community-panel' && communityPanel === session, undefined, undefined, initialState);
    if (!session) return;
    communityPanel = session;
    return showModal('community-panel');
  }

  function setCommunityDock(side: CommunityDockSide, dock?: CommunityDock) {
    communityDocks = { ...communityDocks, [side]: dock };
    if (!vaultKey) return;
    try { localStorage.setItem(`lode.community-docks.v1:${vaultKey}`, JSON.stringify(communityDocks)); }
    catch { /* Leave the dock in this session even if preferences are unavailable. */ }
  }

  function showSidebar(tab?: Layout['detailsTab']) {
    localGraphOpen = false;
    // Commands can open a hidden view without changing the workspace's tab choices.
    temporaryDetailsTab = tab && layout.hiddenDetailsTabs.includes(tab) ? tab : undefined;
    showPanel('details', tab && !temporaryDetailsTab ? { ...layout, detailsTab: tab } : layout);
  }

  function focusSidebarTab() {
    (document.getElementById(sidebarTab ? `tab-${sidebarTab}` : 'choose-sidebar-views')
      ?? document.getElementById('toggle-note-sidebar'))?.focus();
  }

  function closeLookup(restoreFocus: boolean) {
    const anchor = lookupAnchor;
    lookupAnchor = undefined;
    if (restoreFocus) anchor?.restoreFocus();
  }

  function setWordLookupSettings(next: typeof wordLookup) {
    saveWordLookupSettings(next);
    wordLookup = next;
    if (!next.panel && layout.detailsTab === 'lookup') applyLayout({ ...layout, detailsTab: 'outline' });
  }

  async function openLookupPanel() {
    if (!wordLookup.installed) return;
    if (!wordLookup.panel) setWordLookupSettings({ ...wordLookup, panel: true });
    if (distractionFree) await leaveDistractionFree();
    closeLookup(false);
    showSidebar('lookup');
    await tick();
    document.getElementById('word-lookup-term')?.focus();
  }

  function updateWordLookupSettings(next: typeof wordLookup) {
    try { setWordLookupSettings(next); }
    catch (error) { modalError = message(error); }
  }

  async function openDictionarySource(url: string) {
    try {
      if (desktop) await openUrl(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) { modalError = message(error); }
  }

  async function findUnlinkedMentions() {
    if (!activePath || model.busy || model.indexing) return;
    mentionSearch = { project: vaultKey, path: activePath };
    showSidebar('backlinks');
    await tick();
    document.getElementById('tab-backlinks')?.focus();
  }

  async function showLocalGraph() {
    if (!activePath) return;
    leaveFocusMode();
    if (compact || autoDetails) drawer = 'details';
    localGraphOpen = true;
    await tick();
    closeGraphButton?.focus();
  }

  async function closeLocalGraph() {
    localGraphOpen = false;
    await tick();
    if (linksPanel) focusSidebarTab();
    else document.getElementById('toggle-note-sidebar')?.focus();
  }

  async function openGraphNeighbor(path: string) {
    if (!(await openFileTab(path))) return;
    if (compact) drawer = undefined;
    else closeGraphButton?.focus();
  }

  async function openRelationship(path: string, index = focusedPane, sidebar = false) {
    if (!(await openFileTab(path, index))) return;
    if (compact) drawer = undefined;
    await tick();
    if (sidebar && !compact && !autoDetails) document.getElementById('tab-relationships')?.focus();
    else focusNotePane(index);
  }

  function connectRelationship(field: EditableRelationship) {
    const target = note;
    const vault = model.vault;
    if (!target || model.busy || target.outsideVersion !== undefined) return;
    const origin = target.active;
    return chooseProjectNote(t('Choose a note to connect'), (path) => {
      if (model.vault !== vault || model.busy || model.indexing || note !== target || target.active !== origin ||
          target.outsideVersion !== undefined || !model.notes.some((entry) => entry.path === path)) {
        throw new Error(t('The note or project changed. Choose a note to connect again.'));
      }
      if (relationshipGraph?.links(origin, field).has(path)) return notify(t('This relationship already exists.'));
      const source = target.draft;
      const next = addRelationship(source, origin, path, field, builtInSettings.relationships);
      if (next !== source) applyNoteFrontmatter(target, source, next);
    }, origin);
  }

  async function createRelationshipChild(title: string) {
    if (!note || !model.vault || model.busy || model.indexing || note.outsideVersion !== undefined) {
      throw new Error(t('The active note is unavailable.'));
    }
    const parent = note.active;
    const path = newNotePath(title, parentPath(parent));
    await model.createNote(path, addRelationship(model.newNoteMarkdown(), path, parent, 'up', builtInSettings.relationships));
  }

  function showExplorer(tab: Layout['explorerTab']) {
    showPanel('explorer', { ...layout, explorerTab: tab });
  }

  async function goToProjectPath(siblings = false) {
    showExplorer('files');
    await tick();
    await projectPathBar?.start(siblings);
  }

  async function focusEditor() {
    drawer = undefined;
    await tick();
    activeEditor?.focus();
  }

  async function focusNoteSidebar() {
    showSidebar(sidebarTab);
    await tick();
    focusSidebarTab();
  }

  async function showVaultSearch(query?: string, edit?: [number, number]) {
    if (query !== undefined) vaultQuery = query;
    showExplorer('search');
    await tick();
    vaultSearch?.focusQuery(edit);
  }

  async function openSearchTab(search: SearchTab, index = focusedPane) {
    if (model.busy || !panes[index] || !search.query.trim()) return;
    const existing = panes[index].tabs.find(({ path }) => {
      if (!path.startsWith(searchTabPrefix)) return false;
      const tab = searchTabs[path];
      return tab && tab.query === search.query && tab.matchCase === search.matchCase
        && tab.blocks === search.blocks && tab.origin === search.origin;
    });
    const path = existing?.path ?? searchTabPrefix + crypto.randomUUID();
    if (!existing) searchTabs[path] = search;
    if (await openFileTab(path, index)) {
      if (compact) drawer = undefined;
      await tick();
      if (!currentModal && focusedPane === index && activeItem === path) focusNotePane(index);
    } else if (!existing) delete searchTabs[path];
  }

  type FeedPaths = readonly string[] | ((signal: AbortSignal) => Promise<readonly string[]>);
  let noteFeed = $state.raw<{ label: string; paths: FeedPaths; newest: boolean; vault: typeof model.vault }>();

  function openNoteFeed(label: string, paths: FeedPaths, newest = false) {
    if (workspaceBusy) return;
    noteFeed = { label, paths, newest, vault: model.vault };
    return showModal('note-feed');
  }

  function folderFeedAction(folder: string): ContextAction {
    return { label: t('Open as note feed'), run: () => openNoteFeed(folder || projectName,
      model.notes.filter(({ path }) => parentPath(path) === folder).map(({ path }) => path).sort((a, b) => a.localeCompare(b))) };
  }

  function openSearchFeed(bookmark: Extract<Bookmark, { kind: 'search' }>) {
    const { query, mode, matchCase } = bookmark;
    return openNoteFeed(query, mode !== 'vault' ? paletteNotes(query).map(({ id }) => id) : async (signal) => {
      const { paths } = await searchClient.run(model.searchCorpus, {
        query, matchCase: Boolean(matchCase), sort: 'relevance', excludedFolders: treePreferences.hidden, offset: 0, limit: 1,
        savedSearches: mayReferenceSavedSearch(query) ? savedProjectSearches : undefined,
      }, signal);
      return paths.filter(isMarkdown);
    });
  }

  function openDailyFeed() {
    const location = builtInSettings.journal.daily;
    const notes = model.notes.flatMap(({ path }) => {
      const date = journalNoteDate('daily', path, location);
      return date ? [{ path, date: date.getTime() }] : [];
    }).sort((a, b) => a.date - b.date || a.path.localeCompare(b.path));
    return openNoteFeed(t('Daily notes'), notes.map(({ path }) => path), true);
  }

  function selectedSearchText(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const range = target.closest('.cm-editor') ? activeEditor?.selectedRange() : undefined;
    const selection = target.closest('.reading-pane') ? window.getSelection()?.toString() : undefined;
    return searchSelectionPhrase(range ? draft.slice(range.from, range.to) : selection);
  }

  function searchSelectionPhrase(text?: string) {
    const phrase = text?.trim().slice(0, 950).replace(/\r\n?|\n/gu, ' ');
    if (phrase) return quoteSearchTerm(phrase);
  }

  function activeSearchSelection() {
    if ((view === 'read' || view === 'split') && currentUI.previewSelection) {
      const preview = document.querySelector('.document-pane[data-active] .reading-pane');
      const selection = window.getSelection();
      if (selection && preview?.contains(selection.anchorNode) && preview.contains(selection.focusNode)) {
        const phrase = searchSelectionPhrase(selection.toString());
        if (phrase) return phrase;
      }
    }
    const range = view !== 'read' && currentUI.editorSelection ? activeEditor?.selectedRange() : undefined;
    if (range) return searchSelectionPhrase(draft.slice(range.from, range.to));
  }

  function startVaultSearch(query: string, example?: string) {
    vaultSearchMatchCase = false;
    const start = example === undefined ? query.length : query.lastIndexOf(example);
    return showVaultSearch(query, [start, start + (example?.length ?? 0)]);
  }

  function searchActiveFolder(selection?: string) {
    const folder = parentPath(activeItem);
    const path = folder ? `^${literalPattern(folder + '/').replace(/\//gu, '\\/')}` : '^[^/]+$';
    return startVaultSearch(`match-case:path:/${path}/${selection ? ' ' + selection : ''}`);
  }

  function searchActiveLinks(direction: 'linksto' | 'linksfrom', selection?: string) {
    return startVaultSearch(`match-case:${direction}:${quoteSearchTerm(activePath)}${selection ? ' ' + selection : ''}`);
  }

  function showTag(name: string) {
    selectedTag = tagName(name) ?? '';
    showExplorer('tags');
  }

  async function openTagPage(name: string, index = focusedPane, other = false) {
    const pages = model.tagBranches.get(tagKey(name))?.pages;
    if (pages?.length === 1) {
      if (other) await openInOtherPane(pages[0], index);
      else await openFileTab(pages[0], index);
    }
    else showTag(name);
  }

  async function editTagSchema(name: string) {
    const pages = model.tagBranches.get(tagKey(name))?.pages ?? [];
    if (pages.length > 1 || model.busy) return;
    const index = focusedPane;
    try {
      const path = pages[0] ?? await model.createTagPage(name);
      if (!await openFileTab(path, index)) return;
      const document = model.documents.get(path);
      if (!document || document.outsideVersion !== undefined) return;
      const { source, count } = copyNoteProperties(tagSchemaExample, document.draft);
      if (count) document.change(source);
      paneUI[index].blockFocus = undefined;
      void loadEditor().catch(() => {});
      setPane(index, { ...panes[index], view: 'source' });
      if (compact) drawer = undefined;
    } catch (error) { uiError = message(error); }
  }

  function tagActions(name: string, scope: TagScope = 'project'): ContextAction[][] {
    const tag = model.tagBranches.get(tagKey(name));
    const filter = `tag:#${name}`;
    const path = scope === 'note' ? activePath : scope === 'folder' ? parentPath(activePath) : '';
    const pathPattern = path && literalPattern(scope === 'folder' ? path + '/' : path).replaceAll('/', '\\/');
    const query = pathPattern ? `match-case:path:/^${pathPattern}${scope === 'note' ? '$' : ''}/ ${filter}` : filter;
    const addFilter = (term: string) => showVaultSearch(vaultQuery.trim() ? `(${vaultQuery.trim()}) ${term}` : term);
    const page: ContextAction = tag?.pages.length
      ? { label: tag.pages.length === 1 ? t("Open tag page") : t("Show tag pages"), run: () => openTagPage(name) }
      : { label: t('Create tag page'), disabled: model.indexing, run: async () => {
        try {
          const path = await model.createTagPage(name);
          await selectFromTree({ kind: 'note', path });
        } catch (error) { uiError = message(error); }
      } };
    return [[
      { label: t('Browse tag'), run: () => showTag(name) },
      { label: t('Open as note feed'), disabled: !tag?.paths.size, run: () =>
        openNoteFeed(`#${name}`, [...(tag?.paths ?? [])].filter(isMarkdown).sort((a, b) => a.localeCompare(b))) },
      { label: t('Search for tag'), run: () => { vaultSearchMatchCase = false; return showVaultSearch(query); } },
      { label: t('Require tag in search'), run: () => addFilter(filter) },
      { label: t('Exclude tag from search'), run: () => addFilter(`-${filter}`) },
      { label: t('Open a random tagged note'), disabled: !tag?.paths.size, run: () => {
        const paths = [...(tag?.paths ?? [])];
        const choices = paths.length > 1 ? paths.filter((path) => path !== activePath) : paths;
        const path = choices[Math.floor(Math.random() * choices.length)];
        if (path) return selectFromTree({ kind: 'note', path });
      } },
    ], [
      ...(model.vault || tag?.pages.length ? [page] : []),
      ...(tag?.pages.length === 1 || model.vault && !tag?.pages.length
        ? [{ label: t('Edit tag schema'), disabled: model.busy || model.indexing, run: () => editTagSchema(name) }] : []),
      ...(model.vault ? [{ label: t('Rename tag…'), run: () => openTagRename(name) }] : []),
      { label: t('Customize icon for tagged notes'), run: () => openProjectIcon('tag:' + tagKey(name)) },
      { label: t('Copy tag'), run: () => copy(`#${name}`) },
    ]];
  }

  function tagContextMenu(event: MouseEvent, name: string, extra: ContextAction[] = []) {
    openContextMenu(event, [...tagActions(name, tagScope), extra], { surface: 'explorer' });
  }

  function updateTagColors(colors: ReadonlyMap<string, TagColor>) {
    saveTagColors(vaultKey, colors);
    tagColorOverride = { project: vaultKey, colors };
  }

  function colorTags(names: readonly string[], color?: TagColor) {
    const next = new Map(browserTagColors);
    for (const name of names) {
      if (color) next.set(tagKey(name), color);
      else next.delete(tagKey(name));
    }
    updateTagColors(next);
  }

  async function tagNoteDates(paths: ReadonlySet<string>, signal: AbortSignal) {
    void model.fileMetadataRevision;
    const entries = model.notes.filter(({ path }) => paths.has(path)).map((entry) => ({
      path: entry.path, modifiedAt: model.documents.get(entry.path)?.lastSavedAt ?? entry.modifiedAt,
    }));
    const dated = await model.searchDatedCorpus(entries, signal);
    return new Map(dated.map(({ path, modifiedAt }) => [path, modifiedAt ?? 0]));
  }

  function applySelectedTags(names: readonly string[]) {
    const document = note;
    if (!document || model.busy || document.outsideVersion !== undefined) return false;
    const source = document.draft;
    const existing = new Set(document.analysis?.tags.map(tagKey));
    try {
      let markdown = source;
      for (const name of names) if (!existing.has(tagKey(name))) markdown = addNoteMetadata(markdown, 'tag', name);
      if (markdown !== source) applyNoteFrontmatter(document, source, markdown);
      notify(markdown === source ? t('These tags are already on the current note.') : t('Tags applied to the current note.'));
      return true;
    } catch (error) { uiError = message(error); return false; }
  }

  async function openTagRename(name: string, destination = name) {
    if (!model.vault || model.busy) return;
    await showModal('rename-tag');
    if (currentModal !== 'rename-tag') return;
    renameTagFrom = name;
    tagMerge = [];
    newTitle = destination;
    await tick();
    dialog.querySelector('input')?.select();
  }

  async function openTagMove(names: readonly string[]) {
    if (!model.vault || model.busy) return;
    moveTagNames = names;
    tagMerge = [];
    await showModal('move-tags');
  }

  async function submitTagRename(event: SubmitEvent) {
    event.preventDefault();
    if (model.busy) return;
    const moving = currentModal === 'move-tags';
    const moves = moving ? plannedTagMoves : [{ from: renameTagFrom, to: newTitle }];
    if (!moves?.length) return;
    modalError = '';
    try {
      const result = await model.renameTags(moves, tagMerge);
      if (result.kind === 'merge') {
        tagMerge = result.collisions;
        await tick();
        dialog.querySelector<HTMLButtonElement>('.modal-form button[type="submit"]')?.focus();
        return;
      }
      const { updated, skippedHeaders } = result;
      const renamed = moves.map(({ from, to }) => ({ from, to: tagName(to)! }));
      updateTagColors(moveTagColors(browserTagColors, renamed));
      if (tagIcons.size) {
        const next = new Map(projectIcons);
        for (const key of tagIcons.keys()) next.delete('tag:' + key);
        for (const [key, icon] of moveTagColors(tagIcons, renamed)) next.set('tag:' + key, icon);
        try { changeProjectIcons(next); } catch (error) { uiError = message(error); }
      }
      closeModal();
      if (!moving) showTag(newTitle);
      notify(moving ? t('Moved tags in {count} notes.', { count: updated }) : updated === 1
        ? t('Renamed tag in 1 note') : t('Renamed tag in {count} notes', { count: updated }));
      if (skippedHeaders) uiError = skippedHeaders === 1 ? t('1 note has invalid YAML. That header was skipped.')
        : t('{count} notes have invalid YAML. Those headers were skipped.', { count: skippedHeaders });
    } catch (error) { modalError = message(error); }
  }

  function sidebarKeys<T extends string>(event: KeyboardEvent, tabs: readonly T[], active: T, selectTab: (tab: T) => void) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const offset = (event.key === 'ArrowLeft') === language.rtl ? 1 : -1;
    const tab = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1]
      : tabs[(tabs.indexOf(active) + offset + tabs.length) % tabs.length];
    selectTab(tab);
    void tick().then(() => document.getElementById(`tab-${tab}`)?.focus());
  }

  const tablePaletteCommands = $derived(activePath && !attachment && view !== 'read' && !model.busy
    ? activeEditor?.tableActions() ?? [] : []);

  function insertInlinePropertyExample() {
    const selected = activeEditor?.sourceSelection();
    if (!selected || selected.inTable) return;
    const { note, selection } = selected;
    const headerEnd = frontmatter(note)?.end ?? 0;
    const from = Math.max(selection.from, headerEnd);
    const to = selection.from < headerEnd ? headerEnd : selection.to;
    const insert = `${from ? '\n\n' : ''}${inlinePropertyExample}${to < note.length ? '\n\n' : ''}`;
    activeEditor?.applySourceEdits([{ from, to, insert }], note, from + insert.length);
  }

  function toggleWordLookup() {
    modalError = '';
    try {
      const next = { ...wordLookup, installed: !wordLookup.installed };
      saveWordLookupSettings(next);
      wordLookup = next;
      if (!next.installed) {
        closeLookup(false);
      }
      notify(next.installed ? t('Dictionary & Thesaurus enabled') : t('Dictionary & Thesaurus disabled'));
    } catch (error) { modalError = message(error); }
  }


  async function submitBase(event: SubmitEvent) {
    event.preventDefault();
    if (!model.vault?.storageCapabilities.writeBases || model.busy) return;
    try {
      const { baseDefaults } = await import('./lib/bases/model');
      const path = await model.createBase(newTitle, parentPath(activeItem), baseDefaults);
      closeModal();
      await openFileTab(path);
    } catch (error) { modalError = message(error); }
  }

  function captureNoteInsertion(): NoteInsertionTarget | undefined {
    const editor = activeEditor;
    const target = editor?.sourceSelection();
    if (!editor || !target || !activePath || view === 'read' || model.busy) {
      notify(t('Place a single cursor or selection in the active editor.'));
      return;
    }
    return { ...target, editor, path: activePath, vault: model.vault };
  }

  function canApplyNoteInsertion(target: NoteInsertionTarget) {
    return !model.busy && target.vault === model.vault && target.path === activePath &&
      target.editor === activeEditor && view !== 'read';
  }

  function applyNoteInsertion(target: NoteInsertionTarget, insert: string) {
    const { from, to } = target.selection;
    if (!canApplyNoteInsertion(target) || !target.editor.applySourceChange({ from, to, insert, anchor: from + insert.length }, target.note)) return false;
    target.editor.focus();
    return true;
  }

  function insertLocalDate(kind: DateInsertion) {
    const target = captureNoteInsertion();
    if (target) applyNoteInsertion(target, formatLocalDate(new Date(), dateFormats[kind]));
  }

  function openEmojiPicker(index: number) {
    focusedPane = index;
    insertionTarget = captureNoteInsertion();
    if (insertionTarget) void showModal('insert-emoji');
  }

  function insertPickedEmoji(glyph: string) {
    const target = insertionTarget;
    if (!target || !applyNoteInsertion(target, glyph)) {
      modalError = t('The active note changed. Reopen the picker to insert here.');
      return false;
    }
    closeModal();
    target.editor.focus();
    return true;
  }

  function openDateFormats(trigger?: HTMLButtonElement) {
    dateFormatDraft = { ...dateFormats };
    return showModal('insertion-date-formats', trigger);
  }

  function saveDateFormats(event: SubmitEvent) {
    event.preventDefault();
    dateFormats = {
      date: dateFormatDraft.date.trim() ? dateFormatDraft.date : defaultDateFormats.date,
      time: dateFormatDraft.time.trim() ? dateFormatDraft.time : defaultDateFormats.time,
      timestamp: dateFormatDraft.timestamp.trim() ? dateFormatDraft.timestamp : defaultDateFormats.timestamp,
    };
    try { localStorage.setItem(dateFormatsKey, JSON.stringify(dateFormats)); }
    catch { notify(t('Date and time formats saved for this session.')); }
    if (settingsReturn) void backToSettings();
    else closeModal();
  }

  function insertContents() {
    const target = captureNoteInsertion();
    if (!target) return;
    const change = contentsChange(target.note);
    if (!change) { notify(t('Add a heading to the active note first.')); return; }
    if (target.note.slice(change.from, change.to) !== change.insert && !target.editor.applySourceChange(change, target.note)) return;
    target.editor.focus();
  }

  async function snapshotQuery() {
    const target = captureNoteInsertion();
    if (!target) return;
    try {
      const { querySnapshot } = await import('./lib/query-snapshot');
      const change = await querySnapshot(target.note, target.selection.from, target.path, searchEmbeds[0], baseEmbeds[0]);
      if (!change) return notify(t('Place the cursor in a search, Base, Dataview table or list, or query snapshot.'));
      if (canApplyNoteInsertion(target) && target.editor.applySourceChange(change, target.note)) target.editor.focus();
    } catch (error) {
      notify(t('Could not update query snapshot: {error}', { error: String(error) }));
    }
  }

  function openBlockQuery() {
    insertionTarget = captureNoteInsertion();
    if (!insertionTarget) return;
    blockQueryDraft = { tag: '', text: '', folder: '' };
    return showModal('insert-block-query');
  }

  function insertBlockQuery(event: SubmitEvent) {
    event.preventDefault();
    const target = insertionTarget;
    const tag = tagName(blockQueryDraft.tag);
    const text = blockQueryDraft.text.trim();
    const folder = blockQueryDraft.folder.trim().replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
    if (blockQueryDraft.tag.trim() && !tag) { modalError = t('Enter a valid tag, such as #decision.'); return; }
    if (folder && !safeRelative(folder)) { modalError = t('Enter a path relative to the project.'); return; }
    const filters = [
      tag && `tag:#${tag}`,
      text && `content:${quoteSearchTerm(text)}`,
      folder && `path:/^${literalPattern(folder).replaceAll('/', '\\/')}\\//`,
    ].filter(Boolean);
    if (!filters.length) { modalError = t('Enter a tag, text, or source folder.'); return; }
    const markdown = '```query-blocks\n' + filters.join(' ') + '\n```';
    if (!target || !canApplyNoteInsertion(target) ||
      !target.editor.insertMarkdownBlock(markdown, target.note, target.selection.from, frontmatter(target.note)?.end ?? 0)) {
      modalError = t('The active note changed. Reopen the command to insert here.');
      return;
    }
    closeModal();
    target.editor.focus();
  }

  async function openNamedFootnote() {
    insertionTarget = captureNoteInsertion();
    if (!insertionTarget) return;
    footnoteName = footnoteBody = '';
    await showModal('insert-footnote');
  }

  function insertNamedFootnote(event: SubmitEvent) {
    event.preventDefault();
    const target = insertionTarget;
    try {
      if (!target || !canApplyNoteInsertion(target)) throw new Error(t('The active note changed. Reopen the command to insert here.'));
      const at = target.selection.to;
      const label = footnoteName.trim();
      const changes = namedFootnoteEdits(target.note, at, label, footnoteBody.trim(), newFootnotePlacement);
      if (!target.editor.applySourceEdits(changes, target.note, at + label.length + 3)) {
        throw new Error(t('The active note changed. Reopen the command to insert here.'));
      }
      closeModal();
      target.editor.focus();
    } catch (error) { modalError = message(error); }
  }

  const activeFootnoteDestination = $derived(footnoteDestination(activeEditor?.footnoteNotes() ?? [], currentUI.cursor));

  function jumpBetweenFootnotes() {
    const target = captureNoteInsertion();
    if (!target) return;
    const destination = activeFootnoteDestination;
    if (destination) jumpToFootnote(destination);
  }

  async function openProjectLinkPicker(attachments = false) {
    const target = captureNoteInsertion();
    if (!target) return;
    insertionTarget = target;
    initialLinkLabel = target.note.slice(target.selection.from, target.selection.to).replace(/\s+/g, ' ').trim();
    await showModal(attachments ? 'insert-attachment' : 'insert-project-link');
  }

  function insertPickedLink(choice: ProjectLinkChoice) {
    const target = insertionTarget;
    const isAttachment = currentModal === 'insert-attachment';
    try {
      if (!target || !canApplyNoteInsertion(target)) throw new Error(t('The active note changed. Reopen the picker to insert here.'));
      if (!model.entries.some(({ path, kind }) => path === choice.path && kind === (isAttachment ? 'attachment' : 'note'))) {
        throw new Error(t('This file is no longer in the project.'));
      }
      const link = projectLinkMarkdown(target.path, choice, model.resolver, model.linkSettings.wikiPathStyle);
      const markdown = target.inTable && choice.format !== 'markdown' ? link.replaceAll('|', '\\|') : link;
      if (!applyNoteInsertion(target, isAttachment && imageType(choice.path) ? `!${markdown}` : markdown)) {
        throw new Error(t('The active note changed. Reopen the picker to insert here.'));
      }
      closeModal();
      target.editor.focus();
    } catch (error) { modalError = message(error); }
  }

  function openLocalAttachmentPicker() {
    if (!model.vault) return;
    attachmentPickerTarget = captureNoteInsertion();
    if (attachmentPickerTarget) attachmentPicker.click();
  }

  function noteAttachmentLink(from: string, path: string) {
    if (!model.vault || model.busy || !model.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) return;
    return (imageType(path) ? '!' : '') + markdownFileLink(from, path, fileName(path));
  }

  function insertNoteAttachment(path: string) {
    const target = captureNoteInsertion();
    if (!target) return;
    const markdown = noteAttachmentLink(target.path, path);
    if (markdown && applyNoteInsertion(target, markdown)) return;
    notify(t('Could not insert the attachment. Check the active note and project files.'));
  }

  async function createAttachmentFromTemplate(path: string) {
    const target = captureNoteInsertion();
    const vault = target?.vault;
    if (!target || !vault || parentPath(path) !== attachmentTemplateFolder ||
        !model.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) return;
    uiError = '';
    try {
      const bytes = await vault.readAttachmentWithin(path, 100 * 1024 * 1024);
      const current = target.editor.sourceSelection();
      if (!canApplyNoteInsertion(target) || current?.note !== target.note ||
          current.selection.from !== target.selection.from || current.selection.to !== target.selection.to ||
          !target.editor.attachFiles([attachmentInput(new File([bytes], fileName(path)), false)])) {
        notify(t('The active note or selection changed. Choose the template again.'));
        return;
      }
      target.editor.focus();
      await attachmentWrite;
    } catch (error) { uiError = t("Could not create the attachment. {reason}", { reason: message(error) }); }
  }

  function attachPickedFiles(event: Event & { currentTarget: HTMLInputElement }) {
    const target = attachmentPickerTarget;
    attachmentPickerTarget = undefined;
    const files = Array.from(event.currentTarget.files ?? [], (file) => attachmentInput(file, false));
    event.currentTarget.value = '';
    if (!target || !files.length) return;
    const current = target.editor.sourceSelection();
    if (!canApplyNoteInsertion(target) || current?.note !== target.note || current.selection.from !== target.selection.from ||
        current.selection.to !== target.selection.to || !target.editor.attachFiles(files)) {
      notify(t('The active note changed. Run Attach local file again to attach here.'));
      return;
    }
    target.editor.focus();
  }

  function editorPaletteCommands(editorReason: string | undefined, projectReason: string | undefined): PaletteEntry[] {
    const editing = !editorReason ? activeEditor : undefined;
    const available = [...editing?.editingCommands().filter(({ id }) => id !== 'find') ?? [], ...editing?.insertionCommands() ?? [],
      ...editing?.pasteCommands() ?? [], ...tablePaletteCommands.filter(({ id }) => id !== 'table-insert')];
    const activeIds = new Set(available.map(({ id }) => id));
    const tableReason = editorReason ?? t('Place the cursor in a table row or cell where this action applies.');
    const selectionReason = editorReason ?? t('Use a single selection or cursor in the active editor.');
    const missing = [
      ...shortcutCatalog.filter(({ group, id }) => group === 'Editor' && id !== 'find').map(({ id, title }) => ({
        id, title, detail: id.startsWith('paste-') ? 'Clipboard' : 'Editor',
        unavailable: (id === 'paste-attachment' ? projectReason : undefined) ?? selectionReason,
      })),
      ...markdownActions.map(({ id, title, detail, keywords }) => ({ id, title, detail, keywords, unavailable: selectionReason })),
      { id: 'insert-template', title: t('Insert template'), detail: 'Templates', unavailable: projectReason ?? selectionReason },
      ...Object.entries(tableCommandLabels).map(([id, title]) => ({
        id: `table-${id}`, title, detail: 'Markdown table',
        unavailable: id === 'insert' ? editorReason ?? t('Place the cursor on a line outside a Markdown table.') : tableReason,
      })),
      ...[3, 4].map((columns) => ({ id: `insert-table-${columns}`, title: t("Insert {columns}-column table", { columns }), detail: 'Markdown table',
        unavailable: editorReason ?? t('Place the cursor on a line outside a Markdown table.') })),
    ];
    for (const entry of missing) {
      if (!activeIds.has(entry.id)) {
        activeIds.add(entry.id);
        available.push({ ...entry, icon: FileText, run: () => {} });
      }
    }
    return available.map((entry) => ({
      ...entry, title: commandLabel(entry.title), detail: commandLabel(entry.detail), aliases: [...entry.aliases ?? [], entry.title],
      unavailable: entry.unavailable ? commandLabel(entry.unavailable) : undefined,
      editorOnly: true, category: ['Markdown table', 'Templates', 'Clipboard'].includes(entry.detail) ? commandLabel(entry.detail) : t('Editor'),
    }));
  }

  const projectBases = $derived(model.entries.filter(({ path, kind }) => kind !== 'folder' && isBase(path)));
  let paletteBaseViews = $state.raw(new Map<string, string[]>());

  $effect(() => {
    const vault = model.vault;
    if (currentModal !== 'palette' || !vault || !projectBases.length) {
      paletteBaseViews = new Map();
      return;
    }
    const paths = projectBases.map(({ path }) => {
      model.baseRevisions.get(path);
      return path;
    });
    let stale = false;
    paletteBaseViews = new Map();
    void import('./lib/bases/model').then(async ({ parseBase }) => {
      const views = new Map<string, string[]>();
      for (const path of paths) {
        if (stale) return;
        try { views.set(path, parseBase(await vault.readBase(path)).views.map(({ name }) => name)); }
        catch { /* The Base tab reports unreadable or invalid files. */ }
      }
      if (!stale) paletteBaseViews = views;
    }).catch(() => {});
    return () => { stale = true; };
  });

  const paletteCommands = $derived.by((): PaletteEntry[] => {
    const vault = model.vault;
    const busy = model.busy ? t('Wait for the current project operation to finish.') : undefined;
    const panesUnavailable = busy ?? (distractionFree ? t('Leave distraction-free mode first.') : undefined);
    const project = !vault ? t('Open a local project.') : busy;
    const file = !activeItem ? t('Open a file in the active pane.') : busy;
    const markdown = !activePath ? t('Open a Markdown note in the active pane.') : busy;
    const editor = markdown ?? (view === 'read' ? t('Switch to an editing view.') : !activeEditor ? t('Wait for the editor to load.') : undefined);
    const searchSelection = currentModal === 'palette' ? paletteSelectionQuery : activeSearchSelection();
    const desktopOnly = desktopWindow ? undefined : t('Available in Lode Desktop.');
    const localFiles = project ?? (vault?.synced ? t('Open a local project.') : undefined);
    const journal = project ?? (journalRunning ? t('Wait for the current journal action to finish.') : undefined);
    const entries: PaletteEntry[] = [];
    function add(unavailable: string | undefined, ...commands: PaletteEntry[]) {
      entries.push(...commands.map((entry) => unavailable ? { ...entry, unavailable } : entry));
    }
    function addNameable(unavailable: string | undefined, ...commands: PaletteEntry[]) {
      add(unavailable, ...commands.map((entry): PaletteEntry => ({ nameable: 'profile', ...entry })));
    }
    add(undefined,
      { id: 'palette', title: t("Open command palette"), detail: t("Command palette"), icon: Command, run: () => openPalette() },
      { id: 'commands', title: t("Search commands"), detail: t("Command palette"), icon: Command, run: () => openPalette('commands') },
      { id: 'search-notes', title: t("Search notes"), detail: t("Command palette"), icon: Search, run: () => openPalette('notes') },
      { id: 'search-project-headings', title: t("Search project headings"), detail: t("Command palette"), icon: ListTree,
        run: () => openPalette('project-headings'), keywords: 'outline sections jump go to heading' },
      { id: 'search-project-blocks', title: t('Search project blocks'), detail: t('Command palette'), icon: Link2,
        run: () => openPalette('project-blocks'), keywords: 'named block id anchor jump reference' },
      { id: 'open-folder', title: t("Open project"), detail: t("Project"), icon: FolderOpen, run: openFolder, keywords: 'switch choose folder vault',
        unavailable: !desktop ? t('Available in the installed app.') : busy ?? (recordingPhase ? t('Finish recording first.') : undefined) },
      { id: 'new-window', title: t('New window'), detail: t('Project'), icon: FolderOpen, run: openNewWorkspace,
        unavailable: desktopOnly, keywords: 'open another project workspace instance' },
      { id: 'open-loose-file', title: t('Open file'), detail: t('Outside the project'), icon: FileText,
        unavailable: !desktop ? t('Available in the installed app.') : detachedToken ? t('Available in a project or main window.') : busy,
        run: () => looseFileViewer?.pick(), keywords: 'loose external README markdown txt image standalone' },
      { id: 'open-sample-project', title: t("Open sample project"), detail: t("Project"), icon: FolderOpen,
        unavailable: !desktop ? t('Available in the installed app.') : busy ?? (recordingPhase ? t('Finish recording first.') : undefined),
        run: openSampleProject, keywords: 'example starter local folder' },
      { id: 'recent-vaults', title: t("Recent projects"), detail: t("Project"), icon: History,
        unavailable: mobileApp ? t('Choose Open project on mobile.') : undefined, run: openRecentProjects, keywords: 'switch vaults' },
      { id: 'project-link-alias', title: t("Set project link alias"), detail: t("Project"), icon: Link2,
        unavailable: desktopOnly ?? project, run: () => showModal('project-link-alias'), keywords: 'cross-project link name nickname' },
      { id: 'copy-project-note-link', title: t("Copy cross-project note link"), detail: t("Note"), icon: Link2,
        unavailable: desktopOnly ?? project ?? markdown, run: copyProjectNoteLink, keywords: 'cross-project wiki clipboard' },
      { id: 'search-projects', title: t("Search projects and workspaces"), detail: t("Command palette"), icon: Search,
        run: () => openPalette('projects'), keywords: 'switch open load project vault saved workspace' },
      { id: 'paste-lab', title: t("Open Paste Lab"), detail: t("Paste / Import PDF"), icon: ClipboardPaste, run: () => showModal('paste'), keywords: 'convert HTML rich text clipboard extract PDF import file' },
      { id: 'typography', title: t("Open typography settings"), detail: t("Appearance"), icon: Type, run: () => openAppearance('typography'), keywords: 'fonts text size heading scale line height line numbers editor side dividers smart curly quotes apostrophes dashes ellipses arrows' },
      { id: 'appearance', title: t("Open appearance settings"), detail: t("Appearance"), icon: Palette, run: () => openAppearance(), keywords: 'theme presets nord colors palettes preferences' },
      { id: 'community-themes', title: t("Browse themes and CSS snippets"), detail: t("Appearance"), icon: Palette, run: () => openAppearance('themes'), keywords: 'install catalog custom stylesheet author live reload' },
      { id: 'theme', title: theme.mode === 'dark' ? t('Switch to light mode') : t('Switch to dark mode'), detail: t("Appearance"), icon: Palette, run: () => updateTheme(switchThemeMode(theme, theme.mode === 'dark' ? 'light' : 'dark', activeStyle)), keywords: 'toggle theme' },
      { id: 'layout', title: t("Customize layout"), detail: t("Workspace"), icon: PanelsTopLeft, run: () => showModal('layout'), keywords: 'preset dock resize workspace status bar left tool bar toolbar tool rail sidebar auto hide editor width line numbers' },
      { id: 'choose-pane-layout', title: t("Choose pane layout"), detail: t("Workspace"), icon: Columns2,
        run: () => togglePaneLayoutMenu(), unavailable: panesUnavailable,
        keywords: 'split compare one two four notes grid' },
      { id: 'command-buttons', title: t("Manage custom buttons"), detail: t("Workspace"), icon: Command, run: () => openCommandButtons(), keywords: 'toolbar tool rail top bar status bar command shortcuts' },
      { id: 'project-writing-stats', title: t("Project writing statistics"), detail: t("Project"), icon: Type,
        run: () => showModal('project-writing-stats'), unavailable: desktop && !model.vault ? t('Open a project first.') : undefined,
        keywords: 'word count character sentence totals' },
      { id: 'fullscreen', title: t("Toggle fullscreen"), detail: t("Workspace"), icon: Maximize, run: toggleFullscreen,
        unavailable: mobileApp ? t('Available on desktop or in a browser.') : undefined, keywords: 'full screen window' },
      { id: 'workspaces', title: t("Open Workspaces"), detail: t("Workspace"), icon: Layers, run: showWorkspaces, keywords: 'save load open tabs sidebar' },
      { id: 'split-notes', title: panes.length > 1 ? t('Join note panes') : t('Split notes'), detail: t("Workspace"), icon: Columns2,
        run: toggleNoteSplit, unavailable: panesUnavailable, keywords: 'compare notes side by side' },
      { id: 'settings', title: t("Open settings"), detail: t("Workspace"), icon: Settings, run: () => showModal('settings'), keywords: 'performance animations motion blur hover previews file tree folder notes right click context menu simple advanced complex editor caret cursor blink insert overwrite replace' },
      { id: 'keyboard', title: t("Open keyboard shortcuts"), detail: t("Workspace"), icon: Command, run: () => showModal('keyboard'), keywords: 'remap hotkeys keybindings vim' },
      { id: 'backup-settings', title: t("Automatic backup settings"), detail: t("Backups"), icon: History, run: () => showModal('advanced'), keywords: 'file recovery copies snapshots retention interval threshold project ZIP restore' },
      { id: 'explorer', title: explorer ? t('Hide project sidebar') : t('Show project sidebar'), detail: t("Workspace"), icon: PanelLeft, run: () => togglePanel('explorer'), keywords: 'file explorer panel' },
      { id: 'sidebar', title: linksPanel ? t('Hide note sidebar') : t('Show note sidebar'), detail: t("Workspace"), icon: PanelRight, run: () => togglePanel('details'), keywords: 'outline backlinks panel' },
      { id: 'files', title: t("Show files"), detail: t("Project sidebar"), icon: FolderOpen, run: () => showExplorer('files'), keywords: 'file tree explorer' },
      { id: 'vault-search', title: t("Search project"), detail: t("Project sidebar"), icon: Search, run: () => showVaultSearch(), keywords: 'vault full text search' },
      { id: 'project-replace', title: t("Find and Replace"), detail: t("Markdown text"), icon: Search, run: () => openFindReplace(),
        unavailable: busy ?? (!model.notes.length ? t('Open a project with Markdown notes.') : undefined),
        keywords: 'find search replace across project current note folder text all notes bulk preview' },
      { id: 'vault-properties', title: t("Browse project properties"), detail: t("Properties"), icon: List, run: () => showModal('vault-properties'), keywords: 'vault all YAML frontmatter metadata bulk normalize rename convert types fields' },
      { id: 'bookmarks', title: t("Show bookmarks"), detail: t("Project sidebar"), icon: BookmarkIcon, run: () => showExplorer('bookmarks'), keywords: 'saved favorites' },
      { id: 'tags', title: t("Browse tags"), detail: t("Project sidebar"), icon: Tag, run: () => showTag(''), keywords: 'frontmatter hashtag labels' },
      { id: 'outline', title: t("Show outline"), detail: t("Note sidebar"), icon: ListTree, run: () => showSidebar('outline'), keywords: 'table of contents headings toc' },
      { id: 'backlinks', title: t("Show backlinks"), detail: t("Note sidebar"), icon: Link2, run: () => showSidebar('backlinks'), keywords: 'linked mentions incoming links' },
      { id: 'outgoing-links', title: t("Show outgoing links"), detail: t("Note sidebar"), icon: Link2, run: () => showSidebar('outgoing'), keywords: 'outgoing unresolved missing links' },
      { id: 'clean-paste', title: cleanPasteEnabled ? t('Disable Clean Paste') : t('Enable Clean Paste'), detail: t("Paste transform"), icon: ClipboardPaste, run: toggleCleanPaste, keywords: 'clean paste normalize clipboard whitespace' },
      { id: 'markdown-lint', title: markdownLint ? t('Disable Markdown linting') : t('Enable Markdown linting'), detail: t("Editor"), icon: ListChecks, run: toggleMarkdownLint, keywords: 'heading levels list markers trailing whitespace diagnostics' },
      { id: 'guided-tour', title: t("Take the guided tour"), detail: t("Help"), icon: Compass, run: openGuidedTour, keywords: 'welcome onboarding tutorial field guide quick start' },
      { id: 'web-clipper-guide', title: t("Set up Lode Web Clipper"), detail: t("Help"), icon: Globe,
        unavailable: desktopOnly, run: () => openUrl(`https://docs.lodenotes.com${webClipperGuide}`),
        keywords: 'install browser extension clip capture web page article highlights markdown' },
    );
    add(settingsTransferBusy ? t('Wait for the current settings transfer to finish.') : undefined,
      { id: 'export-settings', title: t("Export settings"), detail: t("Settings"), icon: Settings,
        run: () => transferSettings('settings', 'export'), keywords: 'preferences backup JSON save transfer' },
      { id: 'import-settings', title: t("Import settings"), detail: t("Settings"), icon: Settings,
        run: () => transferSettings('settings', 'import'), keywords: 'preferences restore JSON load transfer' },
    );
    add(!desktop ? t('Available in the installed app.') : project ??
      (mobileProjectBusy || exportBusy || recordingPhase ? t('Finish the current project operation or recording first.') : undefined),
      { id: 'export-project-archive', title: t("Export project archive"), detail: t("Project"), icon: FolderOpen,
        run: exportProjectArchive, keywords: 'export project vault ZIP backup' });
    add(busy, { id: 'find-duplicate-titles', title: t("Find duplicate titles"), detail: t("Project search"), icon: Search,
      keywords: 'same note names duplicates filenames across folders', run: () => openNoteAudit('duplicate-titles', t('Duplicate titles'), t('No duplicate note titles.')) });
    add(busy ?? (model.indexing ? t('Wait for the project search index to finish.') : undefined),
      { id: 'find-orphan-notes', title: t("Find orphan notes"), detail: t("Project search"), icon: Search,
        keywords: 'isolated unlinked notes incoming outgoing backlinks', run: () => openNoteAudit('orphans', t('Orphan notes'), t('No orphan notes.')) },
      { id: 'find-no-outgoing-links', title: t("Find notes with no outgoing links"), detail: t("Project search"), icon: Search,
        keywords: 'outbound unlinked notes dangling', run: () => openNoteAudit('no-outgoing', t('Notes with no outgoing links'), t('All indexed notes link to another note.')) });
    add(busy ?? (searchSelection ? undefined : t('Select text in the active note.')),
      { id: 'search-selection', title: t("Search selection"), detail: t("Project Search"), icon: Search,
        keywords: 'selected text phrase across project', run: () => searchSelection ? startVaultSearch(searchSelection) : undefined });
    add(file, { id: 'search-current-folder', title: t("Search current folder"), detail: t("Project Search"), icon: Search,
      keywords: 'path directory active file project', run: () => searchActiveFolder(searchSelection) });
    add(markdown,
      { id: 'search-backlinks', title: t("Search backlinks"), detail: t("Project Search"), icon: Search,
        keywords: 'incoming links linked mentions active note', run: () => searchActiveLinks('linksto', searchSelection) },
      { id: 'search-outgoing-links', title: t("Search outgoing links"), detail: t("Project Search"), icon: Search,
        keywords: 'outbound linked files active note', run: () => searchActiveLinks('linksfrom', searchSelection) });
    add(markdown, {
      id: 'toggle-sliding-notes', title: t('Toggle sliding note panels'), detail: t('Workspace'), icon: BookOpen,
      keywords: 'follow links side by side reading trail', run: toggleSlidingNotes,
    });
    add(busy, ...([
      ['titles', t('Search titles'), 'ext:md file:"title"', 'title', 'note name filename'],
      ['aliases', t('Search aliases'), 'alias:"alias"', 'alias', 'alternate note name'],
      ['tasks', t('Search tasks'), 'task:"task"', 'task', 'checkbox todo done'],
      ['properties', t('Search properties'), '[property]', 'property', 'yaml frontmatter metadata field'],
      ['attachments', t('Search attachments'), 'ext:pdf', 'pdf', 'file type extension images audio PDFs'],
    ] as const).map(([kind, title, query, example, keywords]) => ({
      id: `search-${kind}`, title, detail: t("Project Search"), icon: Search, keywords,
      run: () => startVaultSearch(query, example),
    })));
    add(panesUnavailable,
      { id: 'split-right', title: t("Split right"), detail: t("Workspace"), icon: Columns2, keywords: 'note panes horizontal side by side', run: () => splitNotePanes('columns') },
      { id: 'split-down', title: t("Split down"), detail: t("Workspace"), icon: Rows2, keywords: 'note panes vertical stacked below', run: () => splitNotePanes('rows') },
      { id: 'one-note-pane', title: t("Use one note pane"), detail: t("Workspace"), icon: Square, keywords: 'merge join tabs',
        run: () => setNotePaneLayout('single') },
      { id: 'four-note-panes', title: t("Use four note panes"), detail: t("Workspace"), icon: Grid2X2, keywords: 'split grid 2×2',
        run: () => setNotePaneLayout('grid') },
    );
    add(busy,
      { id: 'toggle-focus-mode', title: t("Toggle focus mode"), detail: t("Workspace"), icon: Maximize,
        keywords: 'hide sidebars restore previous layout', run: toggleFocusMode },
      { id: 'toggle-reading-width', title: t("Toggle reading width"), detail: t("Workspace"), icon: BookOpen,
        keywords: 'cycle narrow standard wide text line length', run: cycleReadingWidth },
      { id: 'focus-project-tree', title: t("Focus project tree"), detail: t("Workspace"), icon: ListTree,
        keywords: 'keyboard focus files explorer sidebar', run: async () => { showExplorer('files'); await focusFiles(); } },
      { id: 'focus-note-sidebar', title: t("Focus note sidebar"), detail: t("Workspace"), icon: PanelRight,
        keywords: 'keyboard focus outline backlinks outgoing', run: focusNoteSidebar },
      { id: 'save-workspace', title: t("Save current workspace"), detail: t("Workspace"), icon: Save, run: showWorkspaces, keywords: 'save workspace tabs panes layout' },
      ...vaultWorkspaces.map((workspace) => ({ id: `load-workspace:${JSON.stringify([vaultKey, workspace.name])}`, title: t('Load workspace: {name}', { name: workspace.name }),
        detail: t("Saved workspace"), icon: Layers, run: () => loadWorkspace(workspace), keywords: 'open restore layout', nameable: 'project' as const })),
    );
    add(busy ?? (singlePane || panes.length < 2 ? t('Show at least two note panes first.') : undefined),
      { id: 'close-note-pane', title: t("Close focused pane"), detail: t("Workspace"), icon: X, keywords: 'merge keep tabs open',
        run: () => closeNotePane(focusedPane) });
    add(distractionFree ? undefined : mobileApp ? desktopOnly : editor, {
      id: 'toggle-distraction-free', title: t("Toggle distraction-free mode"), detail: t("Editor"), icon: Maximize,
      keywords: 'full screen writing focus hide buttons', run: toggleDistractionFree,
    });
    add(editor, { id: 'focus-editor', title: t("Focus editor"), detail: t("Workspace"), icon: PenLine,
      keywords: 'keyboard focus note writing source editor', run: focusEditor });
    add(undefined, { id: 'configure-date-formats', title: t("Configure date and time formats"), detail: t("Editor"), icon: CalendarDays,
      keywords: 'settings local timestamp format pattern', run: openDateFormats });
    add(editor,
      ...dateInsertions.map((kind) => ({ id: `insert-local-${kind}`, title: kind === 'date' ? t('Insert local date') : kind === 'time' ? t('Insert local time') : t('Insert local timestamp'), detail: t('Editor'), icon: CalendarDays,
        editorOnly: true, keywords: 'current now date time timestamp', run: () => insertLocalDate(kind) })),
      { id: 'insert-table-of-contents', title: t("Insert or refresh table of contents"), detail: t("Editor"), icon: ListTree, editorOnly: true,
        keywords: 'insert update regenerate linked toc outline headings', run: insertContents },
      { id: 'query-snapshot', title: t('Create or refresh query snapshot'), detail: t('Editor'), icon: Search, editorOnly: true,
        keywords: 'search base dataview markdown table list', run: snapshotQuery },
      { id: 'insert-block-query', title: t("Insert block query"), detail: t("Editor"), icon: Search, editorOnly: true,
        keywords: 'live search collect matching markdown paragraphs list items tags', run: openBlockQuery },
      { id: 'jump-between-footnotes', title: t("Jump between footnote reference and definition"), detail: t("Editor"), icon: List, editorOnly: true,
        keywords: 'go to citation endnote backlink', run: jumpBetweenFootnotes,
        unavailable: activeFootnoteDestination ? undefined : t('Place the cursor on a linked footnote reference or definition.') },
      { id: 'insert-project-link', title: t("Insert link from project"), detail: t("Editor"), icon: Link2, editorOnly: true,
        keywords: 'choose note heading block link picker markdown wiki embed alias display text', run: () => openProjectLinkPicker() },
      { id: 'insert-existing-attachment', title: t("Insert existing attachment"), detail: t("Editor"), icon: Paperclip, editorOnly: true,
        keywords: 'choose pick project attachment image embed link file', run: () => openProjectLinkPicker(true),
        unavailable: model.entries.some(({ kind }) => kind === 'attachment') ? undefined : t('Add an attachment to the project first.') },
    );
    add(project ?? editor, { id: 'attach-local-file', title: t("Attach local file"), detail: t("Editor"), icon: Paperclip, editorOnly: true,
      keywords: 'add import upload local files attachments images', run: openLocalAttachmentPicker });
    addNameable(project ?? markdown, { id: 'set-note-cover', title: t('Set note cover…'), detail: t('Note'), icon: Paperclip,
      keywords: 'choose image banner header attachment', run: () => openNoteCover() });
    add(desktop ? undefined : t('Available in the installed app.'),
      { id: 'quick-capture', title: t("Quick capture"), detail: quickCapturePath, category: t("Journal"), icon: Inbox, run: () => openCapture(), keywords: 'inbox jot timestamp journal' });
    if (desktopWindow) add(project, { id: 'quick-capture-window', title: t('Open Quick Capture window'), detail: quickCapturePath,
      category: t('Journal'), icon: Inbox, run: openCaptureWindow, keywords: 'pin always on top floating inbox' });
    entries.push({ id: 'plugins', title: t("Manage plugins"), detail: t("Official plugins"), icon: Settings, run: () => showModal('plugins'), keywords: 'official dictionary install extensions updates' });
    addNameable(!activeItem || activeItem.startsWith(pluginTabPrefix) ? t('Open a project file first.') : undefined,
      { id: 'project-icon', title: t("Customize current file icon"), detail: t("Project Icons"), icon: Palette,
        run: () => openProjectIcon(activeItem), keywords: 'emoji symbol color appearance' });
    addNameable(project,
      { id: 'frontmatter-migrations', title: t("Migrate project frontmatter"), detail: t("Frontmatter Migrations"), icon: List,
        run: () => showModal('vault-properties'), keywords: 'yaml migrate migration bulk rename convert property metadata preview undo' });
    addNameable(markdown,
      { id: 'note-relationships', title: t("Show note relationships"), detail: t("Note sidebar"), icon: ListTree,
        run: () => showSidebar('relationships'), keywords: 'hierarchy ancestors descendants parents children typed links previous next' });
    addNameable(markdown ?? project,
      { id: 'note-attachments', title: t("Show note attachments"), detail: t("Note sidebar"), icon: Paperclip,
        run: () => showSidebar('attachments'), keywords: 'attachment browser linked files images thumbnails templates' });
    addNameable(markdown ?? (view === 'read' ? t('Switch to an editing view first.') : undefined),
      { id: 'inline-property-example', title: t("Insert inline property example"), detail: t("Inline Properties"), icon: List,
        run: insertInlinePropertyExample, keywords: 'frontmatter properties controls select input value button' });
    add(mobileApp ? undefined : desktopOnly, { id: 'community-plugins', title: t("Open community plugins"), detail: t("Settings"), icon: Compass, run: () => showModal('community-plugins'), keywords: 'browse install catalog extensions marketplace' });
    add(showSync ? undefined : t('Available in a Lode app workspace.'),
      { id: 'open-sync-status', title: t("Open Sync status"), detail: t("Lode Sync"), icon: Cloud,
        keywords: 'project cloud sync status paused sign in sign up account', run: () => showModal('lode-sync') });
    if (trustedPlugins.canvasViewers.length) {
      for (const { path, kind } of model.entries) {
        if (kind !== 'attachment' || !isCanvas(path)) continue;
        const name = fileName(path).replace(/\.canvas$/i, '');
        add(project, { id: `open-canvas:${path}`, title: t('Open Canvas · {name}', { name }), detail: path, category: t("Visual Workspace"),
          icon: Layers, searchPath: path, run: async () => { await openFileTab(path); } });
      }
    }
    for (const { path } of projectBases) {
      const name = fileName(path).replace(/\.base$/i, '');
      add(project, { id: `open-base:${path}`, title: t('Open Base · {name}', { name }), detail: path, category: t("Bases"),
        icon: List, searchPath: path, run: async () => { await openFileTab(path); } });
      for (const viewName of paletteBaseViews.get(path) ?? []) {
        add(project, { id: `open-base-view:${JSON.stringify([path, viewName])}`, title: t('Open Base view · {name}', { name: viewName }),
          detail: path, category: t("Bases"), icon: List, searchPath: path, keywords: name,
          run: async () => { await openFileAtFragment(path, viewName); } });
      }
    }
    add(windowsDesktop ? undefined : t('Available in Lode for Windows.'),
      { id: 'capture-shortcut', title: t("Save Quick Capture shortcut"), detail: t("Windows"), category: t("Journal"), icon: Inbox,
        run: saveCaptureShortcut, keywords: 'desktop launcher inbox capture' });
    add(busy ?? (panes.length === 2 ? undefined : t('Split the note workspace first.')),
      { id: 'swap-note-panes', title: t("Swap note panes"), detail: t("Workspace"), icon: ArrowLeftRight,
        run: swapNotePanes, keywords: 'move exchange split positions' });
    add(busy ?? (panes.length > 1 || view === 'split' && note ? undefined : t('Split the workspace or use Split view.')),
      { id: 'focus-other-pane', title: t("Focus other note pane"), detail: t("Workspace"), icon: Columns2,
        run: focusOtherPane, keywords: 'switch focus split source preview tabs' });
    const bounds = trustedGrid?.bounds ?? pluginLayoutGrid(getTrustedLayout()).bounds;
    for (const { id, title, direction } of paneArrowShortcuts) {
      const index = adjacentPane(bounds, focusedPane, direction);
      add(busy ?? (index === undefined ? t('There is no note pane in that direction.') : undefined),
        { id, title: commandLabel(title), aliases: [title], detail: t("Workspace"), icon: Columns2, run: () => index !== undefined && focusWorkspacePane(index) });
    }
    for (const { id, title, paneIndex } of paneNumberShortcuts) {
      add(busy ?? (panes[paneIndex] ? undefined : t('There is no note pane with that number.')),
        { id, title: commandLabel(title), aliases: [title], detail: t("Workspace"), icon: Columns2, run: () => focusWorkspacePane(paneIndex) });
    }
    add(busy ?? (pane.tabs.length > 1 ? undefined : t('Open at least two tabs in the active pane.')),
      { id: 'switch-tab', title: t("Switch note tab"), detail: t("Tabs"), icon: ArrowLeftRight, run: () => switchNoteTab(), keywords: 'recent toggle cycle' },
      { id: 'next-tab', title: t("Next note tab"), detail: t("Tabs"), icon: ArrowRight, run: () => switchNoteTab(1) },
      { id: 'previous-tab', title: t("Previous note tab"), detail: t("Tabs"), icon: ArrowLeftRight, run: () => switchNoteTab(-1) },
    );
    add(busy ?? (pane.closed.length ? undefined : t('No closed tabs in the active pane.')),
      { id: 'reopen-tab', title: t("Reopen closed tab"), detail: t("Tabs"), icon: History, run: () => reopenTab() });
    add(busy,
      { id: 'new-tab', title: t("New tab"), detail: t("Tabs"), icon: Plus,
        unavailable: canPickProjectFile ? undefined : t('Open a local project.'),
        keywords: 'create tab open file note attachment', run: () => openFilePicker() },
      { id: 'search-open-tabs', title: t("Search open tabs"), detail: t("Tabs"), icon: Search,
        keywords: 'switch find tabs across panes', run: () => openPalette('open-tabs') },
      { id: 'browse-closed-tabs', title: t("Browse recently closed tabs"), detail: t("Tabs"), icon: History,
        keywords: 'search restore reopen closed tabs', run: () => openPalette('closed-tabs') },
      { id: 'browse-recent-files', title: t("Open recently opened files"), detail: t("Project"), icon: History,
        keywords: 'browse recent file history', run: () => openPalette('recent-files') },
      { id: 'browse-recent-edits', title: t("Open recently edited files"), detail: t("Project"), icon: History,
        keywords: 'browse recent saved modified files', run: () => openPalette('recent-edits') },
      ...Array.from({ length: openTabLimit }, (_, index): PaletteEntry => ({
        id: `go-to-tab-${index + 1}`, title: t('Go to tab {number}', { number: index + 1 }), category: t("Tabs"),
        detail: pane.tabs[index]?.path ?? t('Tabs'), icon: ArrowRight, keywords: 'jump switch tab by number',
        unavailable: pane.tabs[index] ? undefined : t('There is no tab at that position in the active pane.'),
        run: () => goToTab(index + 1),
      })),
    );
    for (const [direction, label, icon] of [[-1, 'left', ChevronLeft], [1, 'right', ChevronRight]] as const) {
      add(busy ?? (reorderTab(pane, direction) === pane ? direction < 0 ? t('The active tab cannot move left within its pin group.') : t('The active tab cannot move right within its pin group.') : undefined),
        { id: `move-tab-${label}`, title: direction < 0 ? t('Move tab left') : t('Move tab right'), detail: t("Tabs"), icon,
          keywords: 'reorder current tab', run: () => setPane(focusedPane, reorderTab(pane, direction)) });
    }
    for (const [mode, title] of [['other', t('Close other tabs')], ['right', t('Close tabs to the right')], ['unpinned', t('Close unpinned tabs')]] as const) {
      add(busy ?? (closeTabs(pane, mode) === pane ? t('No matching unpinned tabs in the active pane.') : undefined),
        { id: `close-tabs-${mode}`, title, detail: t("Tabs"), icon: X, keywords: 'close multiple tabs active pane',
          run: async () => { await activateTabs(closeTabs(pane, mode)); } });
    }
    add((desktop && !vault ? t('Open a local project.') : undefined) ?? panesUnavailable,
      { id: 'go-to-project-path', title: t('Go to project path'), detail: t('Files'), icon: FolderOpen,
        keywords: 'address bar autocomplete directory open file', run: () => goToProjectPath() },
      { id: 'jump-to-sibling-folder', title: t('Jump to sibling folder'), detail: t('Files'), icon: FolderOpen,
        keywords: 'go to directory next to current folder', run: () => goToProjectPath(true) },
    );
    add(file ?? (!containingFolderNote ? t('There is no containing folder note.') : undefined),
      { id: 'open-containing-folder-note', title: t("Open containing folder note"), detail: t("Files"), icon: FolderOpen,
        keywords: 'parent directory overview index', run: () => containingFolderNote && selectFromTree(containingFolderNote) });
    add(file,
      { id: 'close-tab', title: t("Close current tab"), detail: t("Tabs"), icon: X, run: async () => { await activateTabs(closeTab(pane, activeItem)); } },
      { id: 'move-tab-other-pane', title: t("Move current tab to other pane"), detail: t("Tabs"), icon: ArrowLeftRight,
        keywords: 'transfer tab to another split', run: () => moveNoteTab() },
      { id: 'reveal-active-file', title: t("Reveal active file in project tree"), detail: t("Files"), icon: ListTree,
        keywords: 'show current note attachment reveal in files sidebar file explorer', run: () => revealActiveFile(false) },
      { id: 'go-to-parent-folder', title: t("Go to parent folder"), detail: t("Files"), icon: FolderOpen,
        keywords: 'containing directory project root', run: () => revealActiveFile(true) },
      { id: 'bookmark-file', title: activeBookmarked ? t('Remove current file bookmark') : t('Bookmark current file'),
        detail: t("Project"), icon: BookmarkIcon, run: toggleActiveBookmark, keywords: 'pin favorite note attachment' },
      { id: 'copy-project-path', title: t("Copy project-relative path"), detail: t("File"), icon: Copy,
        run: () => copy(activeItem), keywords: 'clipboard relative filename vault path' },
      { id: 'open-in-other-pane', title: t("Open current file in other pane"), detail: t("Workspace"), icon: Columns2,
        run: async () => { await openInOtherPane(activeItem); }, keywords: 'side by side duplicate note attachment split' },
    );
    add(desktopOnly ?? localFiles ?? file ?? (activeItem.startsWith(pluginTabPrefix) ? t('Open a project file.') : undefined),
      { id: 'copy-absolute-path', title: t('Copy absolute path'), detail: t('File'), icon: Copy,
        run: async () => { if (vault) await copy(await vault.absoluteProjectPath(activeItem)); },
        keywords: 'clipboard full filename disk location' });
    add(desktopOnly ?? project,
      { id: 'open-project-folder', title: t("Open project folder"), detail: t("Files"), icon: FolderOpen,
        keywords: 'system file manager explorer finder vault root', run: () => model.vault?.showInFileManager() });
    add(desktopOnly ?? project ?? file,
      { id: 'reveal-active-file-in-manager', title: t("Reveal active file in system file manager"), detail: t("Files"), icon: ExternalLink,
        keywords: 'show current note attachment in explorer finder containing folder', run: () => model.vault?.showInFileManager(activeItem) });
    add(localFiles ?? file ?? (activeItem.startsWith(pluginTabPrefix) ? t('Open a project file.') : undefined),
      { id: 'file-info', title: t('File Info'), detail: t('Files'), icon: FileText,
        keywords: 'properties size dates read-only containing folder checksum sha256', run: () => openFileInfo(activeItem) });
    add(localFiles,
      { id: 'largest-attachments', title: t('Largest Attachments'), detail: t('Files'), icon: Paperclip,
        keywords: 'disk usage folder size large files', run: () => openFileInfo('', true) });
    add(localFiles,
      { id: 'attachment-gallery', title: t('Attachment Gallery'), detail: t('Attachments'), icon: Paperclip,
        keywords: 'browse images photos thumbnails grid storage', run: () => openFileInfo('', true, true) });
    const otherHasFile = panes[nextPaneIndex(focusedPane)]?.tabs.some(({ path }) => path === activeItem);
    add(file ?? (!otherHasFile && panes.reduce((total, current) => total + current.tabs.length, 0) >= openTabLimit
      ? t('Close a tab to make room for the duplicate.') : undefined),
      { id: 'duplicate-tab-into-split', title: t("Duplicate tab into split"), detail: t("Tabs"), icon: Columns2,
        keywords: 'copy current tab other pane side by side', run: async () => { await openInOtherPane(activeItem); } });
    add(mobileApp ? t('Available on desktop or in a browser.') : file ?? (recordingPhase ? t('Finish recording first.') : undefined),
      { id: 'detach-note-tab', title: t("Move current tab to new window"), detail: t("Workspace"), icon: ExternalLink,
        run: () => detachNoteTab(activeItem), keywords: 'detach pop out tab' });
    add(editor, { id: 'bookmark-block', title: t("Bookmark block under cursor"), detail: t("Note"), icon: BookmarkIcon, run: () => bookmarkCurrentBlock() });
    if (currentUI.blockFocus) {
      add(markdown, { id: 'leave-block-focus', title: t("Back to full note"), detail: t("Note"), icon: ListTree, run: () => leaveBlockFocus() });
    } else {
      add(editor, { id: 'focus-block', title: t("Focus block under cursor"), detail: t("Note"), icon: ListTree,
        run: () => focusMarkdownBlock(currentUI.cursor), keywords: 'outline subtree block backlinks' });
    }
    add(markdown,
      { id: 'find', title: t("Find in note"), detail: t("Note"), icon: Search, run: findInActiveNote,
        unavailable: view !== 'read' && !currentUI.blockFocus ? editor : undefined, keywords: 'search text in current note' },
      { id: 'search-note-symbols', title: t("Search symbols in active note"), detail: t("Command palette"), icon: ListTree,
        run: () => openPalette('symbols'), keywords: 'jump heading tag link embed callout' },
      { id: 'search-linked-notes', title: t("Search linked notes"), detail: t("Command palette"), icon: Link2,
        run: () => openPalette('linked-notes'), keywords: 'related incoming outgoing backlinks' },
      { id: 'copy-note-link', title: t("Copy note link"), detail: t("Note"), icon: Link2,
        run: () => copyNoteLink(activePath), keywords: 'clipboard internal markdown reference' },
      { id: 'find-unlinked-mentions', title: t("Find unlinked mentions"), detail: t("Note sidebar"), icon: Link2,
        unavailable: model.indexing ? t('Wait for the project search index to finish.') : undefined,
        run: findUnlinkedMentions, keywords: 'backlinks unlinked references scan' },
      ...noteScrollActions.map(({ id, title }) => ({ id, title: commandLabel(title), aliases: [title], detail: t("Note"), icon: FileText, run: () => { scrollNote(id); } })),
      { id: 'local-graph', title: t("Show local graph"), detail: t("Note sidebar"), icon: Network, run: showLocalGraph,
        keywords: 'connections neighbors incoming outgoing backlinks linked notes' },
      { id: 'note-properties', title: t("Edit note properties"), detail: t("Note"), icon: List,
        run: () => showModal('properties'), keywords: 'yaml frontmatter metadata aliases tags footnote placement' },
      { id: 'add-note-property', title: t("Add property"), detail: t("Note properties"), icon: List,
        run: () => showModal('properties'), keywords: 'new yaml frontmatter metadata field' },
      { id: 'add-yaml', title: t("Add YAML"), detail: t("Note properties"), icon: List,
        unavailable: note?.outsideVersion !== undefined ? t('Resolve the external note change first.') : undefined,
        run: () => openAddYaml(), keywords: 'insert frontmatter common metadata fields' },
      { id: 'add-note-alias', title: t("Add alias"), detail: t("Note properties"), icon: List,
        run: () => showModal('add-alias'), keywords: 'alternate note title yaml frontmatter aliases' },
      { id: 'add-note-tag', title: t("Add tag"), detail: t("Note properties"), icon: Tag,
        run: () => showModal('add-tag'), keywords: 'label hashtag yaml frontmatter tags' },
      { id: 'copy-note-properties', title: t("Copy properties from another note"), detail: t("Note properties"), icon: Copy,
        run: openPropertyCopy, keywords: 'import yaml frontmatter metadata fields aliases tags' },
      { id: 'present-slides', title: t("Present slides"), detail: t("Note"), icon: Presentation, run: presentSlides,
        keywords: 'presentation fullscreen slideshow markdown' },
      { id: 'save', title: t("Save note"), detail: t("Note"), icon: Save, run: async () => { await note?.flush(); } },
      ...views.map((mode) => ({ id: mode.id, title: t('Switch to {mode}', { mode: mode.title }), detail: t('Note view'), icon: mode.icon,
        unavailable: view === mode.id ? t('The active pane already uses {mode}.', { mode: mode.title }) : undefined, run: () => setView(mode.id) })),
    );
    add(markdown ?? project ?? (vault?.storageCapabilities.recordAudio === false ? t('Recording audio requires a local project folder.')
      : !audioRecordingAvailable ? t('Audio recording is unavailable on this device.') : recordingPhase ? t('Finish recording first.') : undefined),
      { id: 'record-audio', title: t("Record audio"), detail: t("Note"), icon: Mic, run: startRecording, keywords: 'microphone voice attachment' });
    add(markdown ?? (exportBusy ? t('Wait for the current export to finish.') : undefined),
      { id: 'export-note', title: t("Print and export"), detail: t("Export"), icon: Printer, run: openExport, keywords: 'pdf html slides' },
      { id: 'export-html', title: t("Export note as HTML"), detail: activePath || t('Export'), category: t("Export"), icon: Globe,
        run: () => exportCurrentNote('html'), keywords: 'save standalone web page' },
      { id: 'export-pdf', title: t("Export note as PDF"), detail: activePath || t('Export'), category: t("Export"), icon: Printer,
        run: () => mobileApp ? exportCurrentNote('pdf') : openExport(), keywords: 'save print document' },
    );
    addNameable(wordLookup.installed ? undefined : t('Enable Dictionary & Thesaurus in Settings → Official plugins → Installed.'), {
      id: 'word-lookup', title: t("Open lookup panel"), detail: t("Dictionary & Thesaurus"), category: t("Official plugins"), icon: BookOpen,
      run: openLookupPanel, keywords: 'define dictionary lookup thesaurus synonyms panel',
    });
    entries.push(...editorPaletteCommands(editor, project));
    entries.push(...headingEditCommands(editor));
    const task = editor ? undefined : activeEditor?.taskCommandTarget();
    add(editor ?? (!task?.checkbox ? t('Place the cursor on a Markdown task.') : undefined),
      { id: 'task-toggle-status', title: t("Toggle task status"), detail: t("Markdown tasks"), icon: ListChecks, editorOnly: true,
        keywords: 'check uncheck complete reopen checkbox', run: () => runTaskCommand('toggle') },
      { id: 'task-cycle-status', title: t("Cycle task status"), detail: t("Markdown tasks"), icon: ListChecks, editorOnly: true,
        keywords: 'checkbox todo doing done in progress', run: () => runTaskCommand('cycle') });
    add(editor ?? (!task || task.checkbox ? t('Place the cursor on a list item without a checkbox.') : undefined),
      { id: 'task-convert-list-item', title: t("Convert list item to task"), detail: t("Markdown tasks"), icon: ListChecks, editorOnly: true,
        keywords: 'bullet ordered list add checkbox', run: () => runTaskCommand('convert') });

    const attachmentPath = attachment;
    const attachmentReason = project ?? (model.entries.some(({ kind, path }) => kind === 'attachment' && path === attachmentPath)
      ? undefined : t('Open a project attachment in the active pane.'));
    add(attachmentReason, { id: 'copy-attachment-file', title: t("Save a copy of attachment"), detail: attachmentPath || t('Attachment'),
      category: t("Attachments"), icon: Save, run: () => vault ? saveAttachmentCopy(vault, attachmentPath) : undefined, keywords: 'export download save as file' });
    const externalAttachmentReason = desktopOnly ?? localFiles ?? attachmentReason
      ?? (supportsExternalAttachment(attachmentPath) ? undefined : t('Open a supported attachment in the active pane.'));
    add(externalAttachmentReason,
      { id: 'open-attachment-system-viewer', title: t('Open in default app'), detail: attachmentPath || t('Attachment'), category: t('Attachments'),
        aliases: [t('Open attachment in system viewer')], icon: ExternalLink,
        run: () => vault?.openAttachmentExternally(attachmentPath), keywords: 'external file system viewer' });
    if (windowsDesktop) add(externalAttachmentReason,
      { id: 'open-attachment-with', title: t('Open with…'), detail: attachmentPath || t('Attachment'), category: t('Attachments'),
        icon: ExternalLink, run: () => vault?.openAttachmentExternally(attachmentPath, true), keywords: 'choose external app Windows' });
    add(project,
      { id: 'rename-tag', title: t("Rename tag across project"), detail: t("Project tags"), icon: Tag,
        unavailable: model.tagBranches.size ? undefined : t('The project has no indexed tags.'),
        run: () => openPalette('rename-tag'), keywords: 'rename tag hashtag frontmatter bulk' },
      { id: 'format-markdown', title: t("Format Markdown"), detail: selectedFiles?.size ? t('Selected notes') : t('Current note'),
        category: t("Editor"), icon: ListChecks, run: () => openMarkdownFormatting(), keywords: 'bulk format bullet list markers trim trailing spaces whitespace preview',
        unavailable: selectedFiles?.size ? (selectedMarkdownPaths.length ? undefined : t('Select at least one Markdown file.')) : markdown },
      { id: 'format-project-markdown', title: t("Format project Markdown"), detail: t("All project notes"), category: t("Editor"), icon: ListChecks,
        run: () => openMarkdownFormatting('project'), keywords: 'bulk lint format all notes whitespace preview',
        unavailable: model.notes.length ? undefined : t('The project has no Markdown notes.') },
    );
    for (const installed of community.plugins) {
      const category = installed.official ? t('Official plugins') : t('Community plugins');
      const name = localizePluginLabel(installed.manifest.name, !!installed.official);
      const terminal = installed.manifest.permissions.includes('terminal:open');
      const reason = !supportsPluginApi(installed.manifest) ? community.diagnostic(installed, vaultKey)
        : (!supportsPluginPlatform(installed) ? t('Unavailable on this platform.')
        : terminal && !terminalAvailable ? t('Open the terminal from a project window.') : mobileApp ? undefined : desktopOnly) ?? (installed.blocked ? t('This plugin is blocked.') :
        community.settings?.safeMode ? t('Downloaded plugins are disabled in safe mode.') :
        !community.enabledFor(!!installed.official) ? t('Enable community plugins in Settings.') :
        (terminal ? localFiles : project) ?? (!community.active(installed, vaultKey) ? t('Allow this plugin in the current project.') :
          terminal && !community.hasPermission(installed, vaultKey!, 'terminal:open') ? t('Allow terminal access for this project.') : undefined));
      addNameable(reason,
        ...(installed.manifest.commands ?? []).map((command) => ({
          id: `community:${installed.manifest.id}:${command.id}`, title: localizePluginLabel(command.title, !!installed.official), aliases: [command.title, installed.manifest.name], category,
          detail: installed.official ? t('{name} · Official plugin', { name }) : t('{name} · Community plugin', { name }), icon: terminal ? TerminalIcon : Command, shortcutEligible: community.active(installed, vaultKey),
          run: () => runCommunityCommand(installed, command.id),
        })),
        ...(installed.manifest.panels ?? []).map((panel) => ({
          id: `community-panel:${installed.manifest.id}:${panel.id}`, title: localizePluginLabel(panel.title, !!installed.official), aliases: [panel.title, installed.manifest.name], category,
          detail: t('{name} · Plugin panel', { name }), icon: PanelsTopLeft, shortcutEligible: community.active(installed, vaultKey),
          run: () => openCommunityPanel(installed, panel),
        })),
      );
      if (terminal && installed.official && installed.manifest.id === terminalPluginId) {
        addNameable(reason ?? markdown, {
          id: `community:${terminalPluginId}:open-here`, title: t('Open Terminal Here'),
          detail: t('Current note folder'), category, icon: TerminalIcon, keywords: 'shell PowerShell working directory',
          shortcutEligible: community.active(installed, vaultKey),
          run: () => { if (activePath) return openTerminal(installed, parentPath(activePath)); },
        });
      }
    }
    trustedPlugins.commandRevision;
    if (trustedPlugins.commands.length) {
      const context = pluginActionContext('command', activeItem);
      const fromPalette = currentModal === 'palette';
      const selection = fromPalette ? palettePluginSelection : context.selection;
      for (const command of trustedPlugins.commands) {
        const availability = command.available({ ...context, selection });
        if (availability === null) continue;
        const { manifest, official } = command.plugin;
        addNameable(project, {
          id: command.id, title: localizePluginLabel(command.title, !!official), detail: localizePluginLabel(manifest.name, !!official),
          aliases: [command.title, manifest.name], icon: Command, keywords: command.keywords,
          category: official ? t('Official plugins') : t('Community plugins'),
          unavailable: availability === true ? undefined : availability || t('Unavailable in this context.'),
          run: () => {
            if (model.busy || !model.vault) return;
            const target = pluginActionContext('command', activeItem);
            const sameTarget = target.pane === context.pane && target.path === context.path && target.viewPath === context.viewPath
              && target.view === context.view;
            return command.run(fromPalette && sameTarget ? { ...target, selection } : target);
          },
        });
      }
    }
    add(project,
      { id: 'new', title: t("New note"), detail: t("Project"), icon: Plus, run: () => openNewNoteDialog(), keywords: 'create markdown file', nameable: 'project' },
      { id: 'new-base', title: t("Create base"), detail: t("Project"), icon: List, run: () => showModal('new-base'), keywords: 'database saved view table properties',
        unavailable: vault?.storageCapabilities.writeBases === false ? t('Creating bases requires a local project folder.') : undefined },
      { id: 'undo-vault-change', title: t("Undo last project change"), detail: t("Project"), icon: History, run: undoVaultChange, keywords: 'undo bulk merge normalization links attachments restore' },
      { id: 'redo-vault-change', title: t("Redo project change"), detail: t("Project"), icon: History, run: () => undoVaultChange(true), keywords: 'redo bulk merge normalization links attachments' },
      { id: 'repair-vault-links', title: t("Repair broken links"), detail: t("Project"), icon: Link2,
        run: () => openVaultMaintenance('repair-vault-links'), keywords: 'fix broken embeds Markdown Canvas replace destination' },
      { id: 'consolidate-attachments', title: t("Consolidate duplicate attachments"), detail: t("Project"), icon: Paperclip,
        run: () => openVaultMaintenance('consolidate-attachments'), keywords: 'deduplicate identical files images audio attachments',
        unavailable: vault?.storageCapabilities.fingerprintAttachments === false ? t('Consolidating attachments requires a local project folder.') : undefined },
      { id: 'project-health', title: t("Run project health check"), detail: t("Project"), icon: ListChecks,
        run: () => showModal('project-health'), keywords: 'audit broken links unused orphan duplicate attachments repair scan' },
      { id: 'import-pdf', title: t("Import PDF"), detail: t("Create a Markdown note"), category: t("Import"), icon: FileText,
        run: () => showModal('import-pdf'), keywords: 'extract scanned document OCR re-OCR' },
      { id: 'attachment-settings', title: t("Attachment settings"), detail: t("Attachments"), icon: Paperclip, run: openAttachmentSettings, keywords: 'folder location screenshots files media' },
      { id: 'attachment-inspector', title: t("Attachment inspector"), detail: t("Attachments"), icon: Paperclip,
        run: () => showModal('attachment-inspector'), keywords: 'scan check broken embeds duplicate images pdfs unused orphan files' },
      { id: 'timestamped-note', title: t("New timestamped note"), detail: t("Project"), icon: Plus, run: createTimestampedNote, keywords: 'create markdown timestamp scratch note' },
      { id: 'new-folder', title: t("New folder"), detail: t("Project"), icon: FolderPlus, run: () => openNewFolderDialog() },
      { id: 'create-missing-folder-notes', title: t("Create missing folder notes"), detail: t("Project"), icon: FolderPlus,
        run: createMissingFolderNotes, keywords: 'create folder note blank markdown all folders nested project wide' },
      { id: 'new-template', title: t("Create template"), detail: t("Templates"), icon: Plus, run: () => showModal('new-template') },
      { id: 'note-from-template', title: t("New note from template"), detail: t("Templates"), icon: FileText, run: () => openNoteFromTemplate() },
      { id: 'refresh', title: t("Refresh project"), detail: t("Project"), icon: RefreshCw, run: refresh, keywords: 'rescan reload files' },
      { id: 'recovery', title: t("File Recovery"), detail: t("Project"), icon: History, run: openRecovery, keywords: 'restore snapshots backups outside edits unsaved drafts' },
      { id: 'project-trash', title: t("Browse project Trash"), detail: t("Project"), icon: Trash2,
        run: () => showModal('project-trash'), keywords: 'Lode Trash deleted files restore recover destination' },
    );
    add(journal,
      ...journalKinds.map((kind): PaletteEntry => ({
        id: kind, title: t('Open {note}', { note: currentJournalLabels[kind] }), detail: t("Journal"), icon: CalendarDays,
        run: () => runJournalNote(kind), keywords: `journal ${kind} note template`,
      })),
      { id: 'journal-calendar', title: t("Open journal calendar"), detail: t("Journal"), icon: CalendarDays, run: openJournalCalendar, keywords: 'month date picker daily weekly monthly yearly' },
      { id: 'daily-note-feed', title: t('Open daily note feed'), detail: t('Journal'), icon: CalendarDays, run: openDailyFeed },
      { id: 'journal-calendar-sidebar', title: t("Show journal calendar in sidebar"), detail: t("Journal"), icon: CalendarDays,
        run: () => showJournalSidebar(), keywords: 'dock pin month date daily weekly monthly yearly' },
      { id: 'journal-calendar-reveal', title: t("Reveal active journal note in calendar"), detail: t("Journal"), icon: CalendarDays,
        unavailable: activeJournalDate ? undefined : t('Open a journal note first.'),
        run: () => showJournalSidebar(activeJournalDate), keywords: 'locate month date daily weekly monthly yearly' },
      { id: 'journal-date', title: t("Open journal note by date"), detail: t("Journal"), icon: CalendarDays,
        run: openJournalDate, keywords: 'type date relative yesterday tomorrow next last week daily weekly monthly yearly' },
      ...journalKinds.map((kind): PaletteEntry => ({
        id: `append-${kind}`, title: t('Append to {note}', { note: currentJournalLabels[kind] }), detail: t("Journal"), icon: CalendarDays,
        run: () => openAppendNote(kind), keywords: `capture add ${kind} journal text selection`,
      })),
    );
    add(project ?? (model.notes.length ? undefined : t('Create a note in this project first.')),
      { id: 'append-note', title: t("Append to a note"), detail: t("Note composer"), icon: PenLine,
        run: () => openAppendNote(), keywords: 'append to heading capture add chosen destination Markdown text selection' });
    for (const kind of journalKinds) {
      add(journal ?? (journalDates.get(kind) ? undefined : t('Open a {kind} note in the active pane.', { kind: journalKindLabels[kind] })),
        { id: `previous-${kind}`, title: t('Previous {kind} note', { kind: journalKindLabels[kind] }), detail: t("Journal"), icon: ChevronLeft, run: () => stepJournalNote(kind, -1) },
        { id: `next-${kind}`, title: t('Next {kind} note', { kind: journalKindLabels[kind] }), detail: t("Journal"), icon: ChevronRight, run: () => stepJournalNote(kind, 1) },
      );
    }
    const batchUnavailable = project ?? (!batchFilePaths.length ? t('Select files or open a file in the active pane.') : undefined);
    add(batchUnavailable, { id: 'move-selected-files', title: t("Move selected files"), detail: t("Project"), icon: FolderOpen,
      run: () => openMoveDialog(batchFilePaths), keywords: 'bulk relocate folder destination collision preview' });
    add(batchUnavailable ?? (batchFilePaths.some((path) => !paletteFiles.get(path)?.file) ? t('Select files only.') : undefined),
      { id: 'rename-pattern', title: t("Rename files by pattern"), detail: t("Project"), icon: Pencil,
        run: () => openMoveDialog(batchFilePaths, 'rename-pattern'), keywords: 'bulk filename prefix suffix numbering preview' },
      { id: 'archive-files', title: t("Archive files"), detail: t("Project"), icon: FolderOpen,
        run: () => openMoveDialog(batchFilePaths, 'archive-files'), keywords: 'bulk move Archive folder selected files preview' });
    add(busy ?? (model.notes.length < 2 ? t('Open a project with at least two notes.') : undefined),
      { id: 'compare-notes', title: t("Compare two notes"), detail: t("Project"), icon: Columns2,
        run: () => showModal('compare-notes'), keywords: 'diff compare side by side Markdown' });
    add(project ?? markdown, ...fileCommands(activePath),
      { id: 'compare-recovery', title: t("Compare current note with recovery snapshot"), detail: activePath || t('Note'), category: t("Note"), icon: Columns2,
        run: () => showModal('compare-recovery'), keywords: 'diff versions compare backup history' },
      { id: 'recovery-current-note', title: t("File Recovery for current note"), detail: activePath || t('Note'), category: t("Note"), icon: History,
        run: () => openRecovery(activePath), keywords: 'restore snapshots backups draft versions' },
      { id: 'reload-note', title: t("Reload note from disk"), detail: activePath || t('Note'), category: t("Note"), icon: RefreshCw,
        run: () => note && reload(note), keywords: 'refresh reread revert discard edits' },
    );
    // Selection counts are reactive. Read the actual range again when executing.
    const selection = currentUI.editorSelection ? activeEditor?.selectedRange() : undefined;
    const selectedMarkdown = selection && draft.slice(selection.from, selection.to).trim();
    if (activeEditor?.hasTableTransform('trim')) {
      add(editor, { id: 'table-trim-whitespace', title: t('Trim whitespace'), detail: t('Formatting'), icon: Type,
        editorOnly: true, run: () => activeEditor?.trimTableSelection() });
    }
    add(editor,
      ...selectionEditCommands.map(({ edit, ...entry }) => ({ ...entry, title: commandLabel(entry.title), detail: commandLabel(entry.detail), aliases: [entry.title], icon: Type, editorOnly: true,
        unavailable: selection || activeEditor?.hasTableTransform(entry.id) ? undefined : t('Select text in the active editor.'),
        run: () => activeEditor?.transformSelection(edit, entry.id) })));
    add(editor ?? (selectedMarkdown ? undefined : t('Select Markdown text in the active editor.')),
      { id: 'move-note-selection', title: t("Move selection to another note"), detail: t("Note composer"), icon: Scissors,
        keywords: 'move selected text existing note destination append leave link', run: () => openSelectionTransfer('move') },
      { id: 'copy-note-selection', title: t("Copy selection to another note"), detail: t("Note composer"), icon: Copy,
        keywords: 'send selected text existing note destination append prepend', run: () => openSelectionTransfer('copy') },
      { id: 'append-note-selection', title: t("Append selection to another note"), detail: t("Note composer"), icon: Copy,
        keywords: 'copy selected text existing note destination end bottom', run: () => openSelectionTransfer('copy', 'append') },
      { id: 'prepend-note-selection', title: t("Prepend selection to another note"), detail: t("Note composer"), icon: Copy,
        keywords: 'copy selected text existing note destination start top', run: () => openSelectionTransfer('copy', 'prepend') });
    add(project ?? editor ?? (selectedMarkdown ? undefined : t('Select Markdown text in the active editor.')),
      { id: 'extract-selection', title: t("Extract selection to a new note"), detail: t("Note composer"), icon: Scissors,
        keywords: 'split selected text separate', run: () => openExtraction(activeEditor?.selectedRange()) },
      { id: 'extract-list-notes', title: t('Turn list items into linked notes'), detail: t('Note composer'), icon: Scissors,
        keywords: 'split outline extract batch wikilinks', run: () => extractListNotes() },
      { id: 'save-selection-template', title: t("Save selection as template"), detail: t("Templates"), icon: FileText, editorOnly: true,
        keywords: 'create reusable Markdown snippet from selected text', run: openSelectionTemplate });
    add(project ?? editor, ...availableTemplates.map((path): PaletteEntry => ({
      id: `insert-template:${path}`, title: t('Insert template · {name}', { name: path.slice(templateFolder.length + 1).replace(/\.md$/i, '') }),
      detail: t("Templates"), icon: FileText, keywords: path, editorOnly: true, run: () => openNamedTemplate(path), nameable: 'project',
    })));
    add(project, ...availableTemplates.map((path): PaletteEntry => ({
      id: `create-from-template:${path}`, title: t('New note from template · {name}', { name: path.slice(templateFolder.length + 1).replace(/\.md$/i, '') }),
      detail: t("Templates"), icon: FileText, keywords: path, run: () => openNamedNoteFromTemplate(path), nameable: 'project',
    })));
    add(project ?? markdown ?? (sections[currentHeading] ? undefined : t('Place the cursor in a heading section.')),
      { id: 'extract-section', title: t("Extract current heading section"), detail: t("Note composer"), icon: Scissors,
        keywords: 'split heading outline separate', run: () => extractSection(sections[currentHeading]) });
    const visibleNames = namedCommands.filter(({ project }) => project === undefined || project === vaultKey);
    for (const { title, template, action } of library?.data.commands ?? []) {
      if (visibleNames.some(command => command.title === title)) continue;
      const path = templateFolder + '/' + template;
      if (!availableTemplates.includes(path)) continue;
      const source = (action === 'create' ? 'create-from-template:' : 'insert-template:') + path;
      const entry = entries.find(item => item.id === source);
      if (entry) add(entry.unavailable, { ...entry, id: 'library:' + title, title, nameable: undefined });
    }
    if (visibleNames.length) {
      const sources = new Map([...entries, ...paletteBookmarks, ...paletteProjects]
        .filter(({ nameable }) => nameable).map((entry) => [entry.id, entry]));
      for (const { id, title, source, noteRule } of visibleNames) {
        const entry = sources.get(source.id);
        add(noteRule ? project : busy ?? (entry ? entry.unavailable : t('The original action is unavailable.')),
          { id, title, detail: entry?.title ?? source.title, category: t("Named commands"), icon: entry?.icon ?? Command,
            editorOnly: entry?.editorOnly, keywords: entry?.keywords,
            run: () => noteRule ? runNoteCreationRule(noteRule, source.id) : entry?.run() });
      }
    }
    const last = commandActivity.recent[0];
    const repeat = last && entries.find(({ id }) => id === last.id);
    entries.push({ id: 'repeat-last-command', title: t("Repeat last command"), detail: repeat?.title ?? last?.title ?? t('Command palette'),
      category: t("Command palette"), icon: History, keywords: 'again rerun recent history',
      unavailable: repeat?.unavailable ?? (!last ? t('Run a command first.') : !repeat ? t('The last command is unavailable here.') : undefined),
      run: () => repeat && executePaletteCommand(repeat),
    });
    return entries.map((entry) => ({ ...entry, category: entry.category ?? entry.detail, shortcut: shortcutLabel(keyboard, entry.id) ?? entry.shortcut }));
  });

  const panelCommands = $derived(new Map(paletteCommands.map((entry) => [entry.id, entry])));

  async function runPanelCommand(id: string) {
    if (workspaceBusy || settingsTransferBusy) return;
    const command = panelCommands.get(id);
    if (!command) return;
    try { await executePaletteCommand(command); }
    catch (error) { uiError = message(error); }
  }

  function panelCommandItem(id: string, label: string, paneIndex = focusedPane): ContextAction {
    const command = panelCommands.get(id);
    return { label, disabled: !command || !!command.unavailable, shortcut: command?.shortcut,
      run: () => {
        if (focusedPane === paneIndex) return runPanelCommand(id);
      },
    };
  }

  function togglePaneLayoutMenu(trigger?: HTMLButtonElement) {
    if (workspaceBusy || distractionFree) return;
    if (menuRequest?.label === t('Pane layout')) {
      const { restoreFocus } = menuRequest;
      menuRequest = undefined;
      restoreFocus();
      return;
    }
    const active = document.activeElement;
    const origin = trigger ?? (active instanceof HTMLElement ? active : undefined);
    const fromPane = origin && notePaneElement()?.contains(origin);
    const reading = fromPane && readingFocused();
    const railButton = document.getElementById('pane-layout-button');
    const anchor = railButton ?? document.getElementById('toggle-note-sidebar');
    const bounds = anchor?.getBoundingClientRect();
    menuRequest = {
      label: t('Pane layout'), trigger: railButton ?? undefined, surface: railButton ? 'rail' : undefined,
      x: language.rtl ? bounds?.left ?? 0 : bounds?.right ?? window.innerWidth,
      y: (railButton ? bounds?.top : bounds?.bottom) ?? 0,
      restoreFocus: () => origin?.focus({ preventScroll: true }),
      groups: [paneLayouts.map(({ id, label, icon }, index) => ({
        label, icon, key: String(index + 1), checked: id === paneLayout,
        run: async () => {
          await setNotePaneLayout(id);
          if ((fromPane || origin && !origin.isConnected) &&
            (document.activeElement === origin || document.activeElement === document.body)) {
            await focusWorkspacePane(focusedPane, reading);
          }
        },
      }))],
    };
  }

  function toggleInsertMenu(trigger: HTMLButtonElement, index: number) {
    if (model.busy) return;
    focusedPane = index;
    toggleButtonMenu(trigger, t('Insert'), [[
      panelCommandItem('insert-project-link', t('Link to a note'), index),
      panelCommandItem('attach-local-file', t('Attach file'), index),
      panelCommandItem('insert-template', t('Insert template'), index),
      panelCommandItem('table-insert', t('Insert table'), index),
      panelCommandItem('insert-block-query', t('Insert block query'), index),
    ]], 'formatting', paneUI[index].id);
  }

  const additionalShortcuts = $derived(paletteCommands.flatMap((entry): CommandShortcut[] =>
    builtInShortcuts.has(entry.id) || !canBindCommand(entry.id) || entry.shortcutEligible === false ? [] :
      [{ id: entry.id, title: entry.title, keywords: `${entry.detail} ${entry.keywords ?? ''}`, group: entry.editorOnly ? 'Editor commands'
        : entry.category === 'Official plugins' || entry.category === 'Community plugins' ? entry.category
        : 'Commands' }]));
  const shortcutsByKey = $derived(shortcutMap(keyboard, additionalShortcuts));
  const pluginHotkeyScopes = $derived({ editor: t('Markdown editor'), reading: t('Reading view'), 'file-tree': t('Files'), workspace: t('Workspace') });
  const contextualPluginShortcuts = $derived([
    ...(paletteCommands.some(({ id, unavailable }) => id === `community:${terminalPluginId}:open` && !unavailable)
      ? [{ title: t('Close Project Terminal'), group: t('Project Terminal'), keys: ['Shift+Escape'] }] : []),
    ...trustedPlugins.hotkeys.map(({ key, scope, pluginName }) => ({
      title: pluginName, group: typeof scope === 'object' ? t("Plugin view · {view}", { view: scope.view.slice(scope.view.lastIndexOf('/') + 1) }) : pluginHotkeyScopes[scope],
      keys: [key],
    })),
  ]);

  function headingPaletteEntries(path: string, sections: readonly Section[], recency?: number): PaletteEntry[] {
    return sections.map((section) => ({
      id: JSON.stringify([path, section.id]), title: section.title, detail: `H${section.level} · ${path}`, icon: ListTree, recency,
      file: { path, location: { kind: 'heading', id: section.id } }, run: () => {},
    }));
  }

  const paletteHeadings = $derived(attachment ? [] : headingPaletteEntries(activePath, sections));

  const symbolIcons = { Tag, Callout: ListTree, Link: Link2, Embed: Paperclip };
  async function paletteSymbols(path: string, signal: AbortSignal): Promise<PaletteEntry[]> {
    const vault = model.vault;
    const raw = await model.previewNote(path, vault, signal) ?? (!signal.aborted ? await model.previewNote(path, vault) : undefined);
    signal.throwIfAborted();
    if (vault !== model.vault || raw === undefined) throw new Error(t('The note could not be read.'));
    const { noteInlineSymbols } = await import('./lib/note-links');
    signal.throwIfAborted();
    const source = editorText(raw);
    const outline = noteOutline(source);
    const headings = headingPaletteEntries(path, outline);
    const symbols = noteInlineSymbols(source).map(({ title, kind, keywords, ...range }) => {
      const id = String(range.from);
      const entry: PaletteEntry = { id, title, keywords, detail: `${kind} · ${path}`, icon: symbolIcons[kind],
        file: { path, location: { kind: 'symbol', id, ...range } }, run: () => {} };
      return { from: range.from, entry };
    });
    return [...headings.map((entry, index) => ({ from: outline[index].from, entry })), ...symbols]
      .sort((a, b) => a.from - b.from).map(({ entry }) => entry);
  }

  let shownPaletteScope = $state<PaletteScope>('all');
  let linkedNotes = $state.raw<PaletteEntry[]>([]);
  let linkedNotesStatus = $state('');
  $effect(() => {
    if (currentModal !== 'palette' || (shownPaletteScope !== 'all' && shownPaletteScope !== 'linked-notes')) return;
    const path = activePath;
    linkedNotes = [];
    linkedNotesStatus = path ? t('Finding linked notes…') : t('Open a note to find linked notes.');
    if (!path || model.indexing) return;
    const request = new AbortController();
    void model.localGraph(path, request.signal, Infinity).then(({ neighbors, skipped }) => {
      if (request.signal.aborted) return;
      linkedNotes = neighbors.flatMap(({ path, direction }) => {
        const entry = paletteFiles.get(path);
        const label = direction === 'both' ? t('Links both ways') : direction === 'incoming' ? t('Incoming link') : t('Outgoing link');
        return entry ? [{ ...entry, detail: `${label} · ${path}` }] : [];
      });
      linkedNotesStatus = skipped ? t('Some project files could not be indexed.') : '';
    }).catch((error) => { if (!request.signal.aborted) linkedNotesStatus = message(error); });
    return () => request.abort();
  });

  function bookmarkResult(bookmark: Bookmark): ResultFile | undefined {
    if (bookmark.kind === 'search' || bookmark.kind === 'folder' || bookmark.kind === 'graph' || bookmark.kind === 'local-graph') return;
    const location: ResultLocation | undefined = bookmark.kind === 'heading' ? { kind: 'heading', id: bookmark.section }
      : bookmark.kind === 'block' ? { kind: 'block', id: bookmark.block } : undefined;
    return { path: bookmark.path, location };
  }

  function graphBookmarkUnavailable(bookmark: Extract<Bookmark, { kind: 'graph' | 'local-graph' }>) {
    if (bookmark.path && !model.entries.some(({ path, kind }) => path === bookmark.path && kind === 'note')) {
      return t('The bookmarked graph’s note is missing.');
    }
    if (bookmark.kind === 'graph' && !trustedPlugins.graphBookmarkViewers.some(({ project }) => project === vaultKey)) {
      return t('Enable an up-to-date Visual Workspace plugin for this project to open this bookmark.');
    }
  }

  const paletteBookmarks = $derived(currentBookmarks.map((bookmark): PaletteEntry => {
    const file = bookmarkResult(bookmark);
    return { id: bookmarkId(bookmark), ...bookmarkLabel(bookmark), icon: BookmarkIcon, file,
      nameable: bookmark.kind === 'search' ? 'project' : undefined,
      recency: file && fileRecency.get(file.path),
      unavailable: bookmark.kind === 'graph' || bookmark.kind === 'local-graph' ? graphBookmarkUnavailable(bookmark)
        : bookmark.kind === 'folder' && !model.entries.some(({ path, kind }) => path === bookmark.path && kind === 'folder')
        ? t('The bookmarked folder is missing.')
        : file && !model.entries.some(({ path, kind }) => path === file.path && kind !== 'folder') ? t('The bookmarked file is missing.') : undefined,
      run: () => openBookmark(bookmark) };
  }));
  const paletteTags = $derived([...model.tagBranches.entries()]
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([key, { name, paths }]): PaletteEntry => ({
      id: key, title: name, detail: `${paths.size} ${paths.size === 1 ? 'note' : 'notes'}`, icon: Tag,
      run: () => showTag(name),
    })));

  const paletteTagRenames = $derived(paletteScope === 'rename-tag' ? paletteTags.map((entry) => ({
    ...entry, title: `#${entry.title}`, run: () => openTagRename(entry.title),
  })) : []);

  const recentPalettePaths = $derived([...new Set([
    ...pane.recent, ...panes.flatMap((item, index) => index === focusedPane ? [] : item.recent),
  ])]);
  let recentEditDates = $state.raw<readonly { path: string; modifiedAt?: number }[]>([]);
  let recentEditStatus = $state('');
  $effect(() => {
    if (currentModal !== 'palette' || (shownPaletteScope !== 'all' && shownPaletteScope !== 'recent-edits')) return;
    const files = model.entries.filter(({ kind }) => kind !== 'folder');
    if (!model.vault) { recentEditDates = files; recentEditStatus = ''; return; }
    const request = new AbortController();
    recentEditDates = [];
    recentEditStatus = t('Reading file dates…');
    void model.searchDatedCorpus(files.map(({ path }) => ({ path })), request.signal, shownPaletteScope === 'all').then((dated) => {
      if (request.signal.aborted) return;
      recentEditDates = dated;
      recentEditStatus = '';
    }).catch((error) => { if (!request.signal.aborted) recentEditStatus = message(error); });
    return () => request.abort();
  });
  const fileRecency = $derived(new Map(recentPalettePaths.map((path, index) => [path, recentPalettePaths.length - index])));
  const paletteProjectHeadings = $derived(shownPaletteScope === 'all' || shownPaletteScope === 'project-headings'
    ? model.notes.flatMap(({ path }) => headingPaletteEntries(path, model.noteSections(path) ?? [], fileRecency.get(path))) : []);
  const paletteFiles = $derived.by(() => {
    const files = new Map<string, PaletteEntry>();
    for (const { path, kind } of model.entries) {
      files.set(path, {
        id: path, title: kind === 'note' ? noteTitle(path) : fileName(path),
        detail: parentPath(path) || model.vault?.name || t('Sample project'),
        icon: kind === 'note' ? FileText : kind === 'folder' ? FolderOpen : Paperclip,
        aliases: kind === 'note' ? model.noteAliases(path, true) : undefined,
        recency: fileRecency.get(path),
        file: kind === 'folder' ? undefined : { path }, folder: kind === 'folder' ? path : undefined,
        run: () => { if (kind === 'folder') revealInFiles(path, kind); },
      });
    }
    return files;
  });

  const paletteProjects = $derived.by((): PaletteEntry[] => {
    const busy = model.busy || mobileProjectBusy ? t('Wait for the current project operation to finish.') : undefined;
    const switching = busy ?? (recordingPhase ? t('Finish recording first.') : undefined);
    const roots = new Set([...recentVaults, ...savedWorkspaces.flatMap(({ vault }) => vault ? [vault] : []), ...(vaultKey ? [vaultKey] : [])]);
    const names = mobileApp ? mobileProjects : desktop ? [...roots] : [];
    const projectEntries = names.map((key): PaletteEntry => {
      const title = mobileApp ? key : new DesktopVault(key).name;
      const active = mobileApp ? model.vault?.name === key : vaultKey === key;
      return { id: `project:${key}`, title, detail: mobileApp ? t('Local project') : key, icon: FolderOpen,
        keywords: 'open switch project vault', unavailable: active ? t('This project is already open.') : switching,
        run: () => mobileApp ? manageMobileProject('open', key) : switchVault(key) };
    });
    const workspaceEntries = savedWorkspaces.flatMap((workspace): PaletteEntry[] => {
      const { vault: root, name } = workspace;
      const project = root ? new DesktopVault(root).name : t('Sample project');
      if (root !== vaultKey && (!root || !desktop || mobileApp && !mobileProjects.includes(project))) return [];
      return [{ id: `project-workspace:${JSON.stringify([root, name])}`, title: name,
        detail: t("Saved workspace · {project}", { project: root ?? project }), icon: Layers, keywords: 'load open restore layout',
        nameable: root === vaultKey ? 'project' : undefined,
        unavailable: root === vaultKey ? busy : switching, run: () => openPaletteWorkspace(workspace) }];
    });
    return [...projectEntries, ...workspaceEntries];
  });

  const paletteProjectEntries = $derived.by((): Record<ProjectPaletteScope, PaletteEntry[]> => {
    function tabEntries(key: 'tabs' | 'closed') {
      return [focusedPane, ...[...panes.keys()].filter((index) => index !== focusedPane)].flatMap((index) =>
        panes[index][key].flatMap(({ path }, position) => {
          const entry = paletteFiles.get(path);
          if (!entry?.file) return [];
          return [{ ...entry, id: JSON.stringify([index, path]), file: { path, pane: index },
            detail: key === 'tabs' ? t('Pane {pane} · Tab {tab} · {detail}', { pane: index + 1, tab: position + 1, detail: entry.detail })
              : t('Pane {pane} · {detail}', { pane: index + 1, detail: entry.detail }),
            recency: undefined }];
        }));
    }
    return {
      'new-tab': [...paletteFiles.values()].filter(({ file }) => file && !pane.tabs.some(({ path }) => path === file.path)),
      'open-tabs': tabEntries('tabs'),
      'project-blocks': shownPaletteScope === 'project-blocks' ? model.namedBlocks.map(({ path, id }) => ({
        id: JSON.stringify([path, '^' + id]), title: '^' + id, detail: path, icon: Link2, recency: fileRecency.get(path),
        file: { path, location: { kind: 'block', id } }, run: () => {},
      })) : [],
      'closed-tabs': tabEntries('closed'),
      'recent-files': recentPalettePaths.flatMap((path) => {
        const entry = paletteFiles.get(path);
        return entry?.file ? [entry] : [];
      }),
      'recent-edits': recentEditDates.map(({ path, modifiedAt }) => ({ path, modifiedAt: Math.max(modifiedAt ?? 0, model.documents.get(path)?.lastSavedAt ?? 0) || undefined }))
        .sort((a, b) => (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0)).flatMap(({ path, modifiedAt }, index, files) => {
          const entry = paletteFiles.get(path);
          return entry?.file && modifiedAt !== undefined ? [{ ...entry, recency: files.length - index,
            detail: `${new Date(modifiedAt).toLocaleString()} · ${entry.detail}` }] : [];
        }),
      folders: [...paletteFiles.values()].filter(({ folder }) => folder),
      attachments: model.entries.flatMap(({ path, kind }) => kind === 'attachment' ? [paletteFiles.get(path)!] : []),
      tags: paletteTags,
      'linked-notes': linkedNotes,
      'saved-searches': paletteBookmarks.filter(({ file }) => !file),
      projects: paletteProjects,
    };
  });

  function paletteNotes(query: string): PaletteEntry[] {
    const term = query.toLowerCase();
    return rankPaletteEntries(model.notes.map(({ path }) => paletteFiles.get(path)!), query,
      (entry) => model.matchesNoteText(entry.id, term));
  }

  function paletteTagPages(query: string): PaletteEntry[] {
    const name = tagName(query);
    if (!name) return [];
    return (model.tagBranches.get(tagKey(name))?.pages ?? []).flatMap((path) => paletteFiles.get(path) ?? []);
  }

  function previewExcerpt(source: string, query: string, from?: number, bodyStart = 0) {
    const match = query ? source.toLowerCase().indexOf(query.toLowerCase(), bodyStart) : -1;
    const start = from ?? Math.max(bodyStart, match - 90);
    const end = start + 620;
    const text = source.slice(start, end).trim();
    return text ? `${start > bodyStart && from === undefined ? '…' : ''}${text}${end < source.length ? '…' : ''}` : '';
  }

  async function previewPaletteFile({ path, location }: ResultFile, query: string, signal: AbortSignal): Promise<ResultPreview | undefined> {
    const vault = model.vault;
    if (isMarkdown(path)) {
      const raw = await model.previewNote(path, vault, signal);
      if (raw === undefined) return;
      const source = location?.kind === 'symbol' ? editorText(raw) : raw;
      signal.throwIfAborted();
      const from = location?.kind === 'symbol' ? (await import('./lib/note-links')).locateOccurrence(source, location)?.from
        : location?.kind === 'heading' ? noteOutline(source).find(({ id }) => id === location.id)?.from
        : location?.kind === 'block' ? noteFragment(source, `^${location.id}`)?.from : undefined;
      const text = previewExcerpt(source, query, from, frontmatter(source)?.end);
      return { kind: 'text', text: text || t('This note is empty.') };
    }
    if (!vault) return;
    const type = imageType(path);
    if (type) {
      const bytes = await vault.readAttachmentWithin(path, 12 * 1024 * 1024, signal);
      return { kind: 'image', url: URL.createObjectURL(new Blob([bytes], { type })) };
    }
    const media = mediaKind(path);
    if (media) {
      const url = await vault.media(path);
      if (url) return { kind: media, url };
    }
    if (isPdf(path)) {
      const passages = model.indexedAttachmentPassages(path);
      const term = query.toLowerCase();
      const passage = (term && passages?.find(({ text }) => text.toLowerCase().includes(term))) || passages?.[0];
      if (passage?.location.kind === 'pdf') return { kind: 'text', text: t('Page {page}', { page: passage.location.page }) + '\n\n' + previewExcerpt(passage.text, query) };
    }
  }

  function revealInFiles(path: string, kind: VaultEntry['kind']) {
    if (hiddenInTree(path)) showHiddenFolders = true;
    revealFolder = { path: kind === 'folder' ? path : parentPath(path), target: path || undefined };
    showExplorer('files');
    if (path) notify(t('Revealed {name} in Files', { name: fileName(path) }));
  }

  async function focusFiles(path = activeItem) {
    await tick();
    const tree = document.querySelector('#panel-files .vault-tree');
    const row = path ? tree?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(path)}"]`) : undefined;
    const target = row?.matches('button') ? row : row?.querySelector<HTMLElement>('button, input');
    (target ?? tree?.querySelector<HTMLElement>('.tree-root') ?? document.getElementById('tab-files'))?.focus();
  }

  async function revealActiveFile(parent: boolean) {
    const entry = model.entries.find(({ path }) => path === activeItem);
    if (!entry || model.busy) return;
    const path = parent ? parentPath(entry.path) : entry.path;
    revealInFiles(path, parent ? 'folder' : entry.kind);
    await focusFiles(path);
  }

  async function openProjectPath(entry: VaultEntry) {
    if (model.busy) return;
    if (entry.kind !== 'folder') return selectFromTree(entry);
    if (previewOpen) showFolderPreview(entry.path);
    revealInFiles(entry.path, 'folder');
    await focusFiles(entry.path);
  }

  async function paletteLink(entry: PaletteEntry) {
    if (!entry.file) throw new Error(t('Choose a file result to copy a link.'));
    const { path, location } = entry.file;
    if (!location) return noteLink(path);
    if (location.kind === 'symbol') throw new Error(t('Choose a heading or block to copy a link to a location.'));
    if (location.kind === 'block') return noteLink(path, `^${location.id}`, entry.title);
    const source = await model.previewNote(path, model.vault);
    if (source === undefined) throw new Error(t('The note is missing.'));
    const outline = noteOutline(source);
    const section = outline.find(({ id }) => id === location.id);
    const fragment = section && sectionFragment(source, outline, section);
    if (!fragment) throw new Error(t("The heading “{title}” has no unique link.", { title: entry.title }));
    return noteLink(path, fragment, entry.title);
  }

  function paletteResultActions(entry: PaletteEntry, search: PaletteSearch): ContextAction[] {
    const named = namedCommands.find(({ id }) => id === entry.id);
    if (named) return [
      { label: named.noteRule ? t('Edit creation rule') : t('Rename command'), run: () => editNamedCommand(named, search) },
      { label: t('Remove named command'), run: () => removeNamedCommand(named) },
    ];
    if (entry.unavailable) return [];
    if (entry.nameable) return [{ label: t('Create named command'), run: () => editNamedCommand({
      id: `named-${crypto.randomUUID()}`, title: entry.title, source: { id: entry.id, title: entry.title },
      project: entry.nameable === 'project' ? vaultKey : undefined,
    }, search) }];
    const path = entry.file?.path ?? entry.folder;
    if (!path) return [];
    const kind = model.entries.find((item) => item.path === path)?.kind;
    if (!kind) return [];
    if (entry.file?.location?.kind === 'symbol') return [{ label: t('Reveal in Files'), run: () => revealInFiles(path, kind) }];
    const actions: ContextAction[] = search.scope === 'symbols' ? [] : [
      { label: t('Rename'), disabled: model.busy, run: () => {
        resumePalette = search;
        return openRenameDialog(kind === 'folder' ? 'rename-folder' : kind === 'note' ? 'rename' : 'rename-attachment', path);
      } },
      { label: t('Move'), disabled: model.busy, run: () => {
        resumePalette = search;
        return openMoveDialog([path]);
      } },
    ];
    if (entry.file) {
      const location = entry.file.location;
      const target: BookmarkTarget = location?.kind === 'heading' ? { kind: 'heading', path, section: location.id, title: entry.title }
        : location?.kind === 'block' ? { kind: 'block', path, block: location.id, title: entry.title } : { kind: 'file', path };
      actions.push({ label: bookmarkIds.has(bookmarkId(target)) ? t("Remove bookmark") : t("Bookmark"), run: () => toggleBookmark(target) },
        { label: t('Copy link'), run: async () => copy(await paletteLink(entry), false) });
    }
    actions.push({ label: t('Reveal in Files'), run: () => revealInFiles(path, kind) });
    return actions;
  }

  function paletteBulkActions(entries: PaletteEntry[], search: PaletteSearch): ContextAction[] {
    const files = new Map<string, ResultFile>();
    for (const { file } of entries) {
      if (file && !files.has(file.path)) files.set(file.path, file);
    }
    const paths = [...files.keys()];
    const unavailable = model.busy || paths.some((path) => !paletteFiles.get(path)?.file);
    return [
      { label: t('Open selected'), disabled: unavailable, run: () => openPaletteSelection([...files.values()]) },
      { label: t('Copy links'), disabled: unavailable, run: async () => copy((await Promise.all(entries.map(paletteLink))).join('\n'), false) },
      { label: t('Move selected'), disabled: unavailable, run: () => {
        resumePalette = search;
        return openMoveDialog(paths);
      } },
      { label: t('Rename by pattern'), disabled: unavailable || !model.vault, run: () => {
        resumePalette = search;
        return openMoveDialog(paths, 'rename-pattern');
      } },
      { label: t('Archive selected'), disabled: unavailable || !model.vault, run: () => {
        resumePalette = search;
        return openMoveDialog(paths, 'archive-files');
      } },
    ];
  }

  async function openPaletteSelection(files: ResultFile[]) {
    if (model.busy || !files.length) return;
    const tabPanes = new Map<string, number>();
    for (const [index, current] of panes.entries()) {
      for (const { path } of current.tabs) {
        if (!tabPanes.has(path) || index === focusedPane) tabPanes.set(path, index);
      }
    }
    const needed = files.filter(({ path }) => !tabPanes.has(path)).length;
    const total = panes.reduce((count, current) => count + current.tabs.length, 0);
    if (total + needed > openTabLimit) {
      throw new Error(t("Only {openTabLimit} tabs can be open. Close tabs or select fewer files.", { openTabLimit }));
    }
    let next = panes;
    for (const { path, location } of files) {
      const existing = tabPanes.get(path);
      const index = existing ?? focusedPane;
      if (existing === undefined) {
        const opened = openTabInPanes(next, index, path, true);
        if (!opened) throw new Error(t('Could not make room for the selected tabs.'));
        next = opened;
      }
      if (location) {
        next = next.map((current, position) => position === index ? {
          ...current, tabs: current.tabs.map((tab) => tab.path === path ? { ...tab, pendingLocation: location } : tab),
        } : current);
      }
    }
    const first = files[0].path;
    const focus = tabPanes.get(first) ?? focusedPane;
    next = next.map((current, index) => index === focus ? openTab(current, first) : current);
    if (!(await changePanes(next, focus))) throw new Error(model.error || t('Could not open the selected files.'));
    if (compact) drawer = undefined;
    closeModal();
    await tick();
    if (!currentModal) focusNotePane(focus);
  }

  function updateCommandActivity(next: CommandActivity) {
    commandActivity = next;
    saveCommandActivity(next);
  }

  function editNamedCommand(command: NamedCommand, search: PaletteSearch) {
    commandNameDraft = command;
    noteRuleDraft = { pattern: '', folder: '', reopen: true, ...command.noteRule };
    pinNamedCommand = commandActivity.pinned.some(({ id }) => id === command.id);
    resumePalette = search;
    return showModal('name-command');
  }

  function submitNamedCommand(event: SubmitEvent) {
    event.preventDefault();
    if (!commandNameDraft || !newTitle.trim()) return;
    const pattern = noteRuleDraft.pattern.trim();
    const noteRule = pattern ? { pattern, folder: noteRuleDraft.folder.trim(), reopen: noteRuleDraft.reopen } : undefined;
    const command = { ...commandNameDraft, title: newTitle.trim(), noteRule };
    try { if (noteRule) noteCreationRulePath(noteRule, new Date()); }
    catch (error) { modalError = message(error); return; }
    const { id, title } = command;
    if (namedCommands.some((other) => other.id !== id && other.title.toLowerCase() === title.toLowerCase() &&
      (command.project === undefined || other.project === undefined || command.project === other.project))) {
      modalError = t('A named command already uses this name.');
      return;
    }
    const next = namedCommands.some((other) => other.id === id)
      ? namedCommands.map((other) => other.id === id ? command : other)
      : [...namedCommands, command];
    try {
      saveNamedCommands(next);
      namedCommands = next;
    } catch (error) {
      modalError = message(error);
      return;
    }
    const { pinned, recent } = commandActivity;
    const renameReference = (entry: { id: string; title: string }) => entry.id === id ? { id, title } : entry;
    updateCommandActivity({
      pinned: pinNamedCommand ? (pinned.some((entry) => entry.id === id) ? pinned.map(renameReference) : [...pinned, { id, title }])
        : pinned.filter((entry) => entry.id !== id),
      recent: recent.map(renameReference),
    });
    void openPalette('commands', `>${title}`);
  }

  async function removeNamedCommand(command: NamedCommand) {
    const prompt = t("Remove the named command “{title}” and its shortcut?", { title: command.title });
    if (!await confirm(prompt, { title: t('Remove named command'), okLabel: t('Remove') })) return;
    const next = namedCommands.filter(({ id }) => id !== command.id);
    saveNamedCommands(next);
    namedCommands = next;
    const keep = ({ id }: { id: string }) => id !== command.id;
    updateCommandActivity({ pinned: commandActivity.pinned.filter(keep), recent: commandActivity.recent.filter(keep) });
    const overrides = { ...keyboard.overrides };
    delete overrides[command.id];
    updateKeyboard({ ...keyboard, overrides });
  }

  function recordPaletteCommand(entry: PaletteEntry) {
    if (['repeat-last-command', 'palette', 'commands', 'search-notes', 'search-projects'].includes(entry.id)) return;
    updateCommandActivity({ ...commandActivity, recent: recordCommand(commandActivity.recent, entry) });
  }

  async function executePaletteCommand(entry: PaletteEntry, run: () => unknown = entry.run) {
    if (entry.unavailable) return;
    if (await run() !== false) recordPaletteCommand(entry);
  }

  function assignPaletteShortcut(entry: PaletteEntry, binding: string) {
    if (!builtInShortcuts.has(entry.id) && !additionalShortcuts.some(({ id }) => id === entry.id)) {
      return t('This command is no longer eligible for a shortcut.');
    }
    const result = changeShortcut(keyboard, entry.id, binding, additionalShortcuts);
    if (!result.settings) return result.error;
    updateKeyboard(result.settings);
  }

  function destinationReason({ path }: ResultFile, destination: ResultDestination) {
    if (model.busy) return t('Wait for the current project operation.');
    if (destination === 'new-window') {
      if (mobileApp) return t('Available on desktop or in a browser.');
      if (recordingPhase) return t('Finish recording first.');
    }
    if (destination === 'current' && activeItem !== path && pane.tabs.some((tab) => tab.path === activeItem && tab.pinned)) {
      return t('The active tab is pinned.');
    }
    if (destination === 'background' && activeItem === path) return t('This file is already active.');
  }

  async function openPaletteFile(file: ResultFile, destination: ResultDestination) {
    const { path, location } = file;
    if (!model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) {
      notify(t('This file is missing. Refresh the project if it was restored.'));
      return;
    }
    if (destination === 'new-window') {
      model.busy = model.managingFiles = true;
      try {
        if (!(await model.flush())) return;
        await launchDetachedNote({ tab: { path, pinned: false, pendingLocation: location }, vault: vaultKey, view }, desktop);
      } finally { model.busy = model.managingFiles = false; }
      return;
    }
    const index = destination === 'new-tab' && file.pane !== undefined && panes[file.pane]
      ? file.pane : focusedPane;
    if (destination === 'background') {
      const opened = openTabInPanes(panes, index, path, true);
      if (!opened) { notify(t('Close a tab to make room for a background tab.')); return; }
      panes = opened;
      if (location) {
        const current = panes[index];
        setPane(index, { ...current, tabs: current.tabs.map((tab) => tab.path === path ? { ...tab, pendingLocation: location } : tab) });
      }
      return;
    }
    const destinationPane = destination === 'other-pane' ? nextPaneIndex(index) : index;
    const replace = destination === 'current' ? replaceActiveTab(pane, path) : undefined;
    const opened = destination === 'other-pane' ? await openInOtherPane(path, index)
      : replace ? await activateTabs(replace, index) : await openFileTab(path, index);
    if (!opened || panes[destinationPane]?.active !== path) return;
    await jumpToResultLocation(path, destinationPane, location);
    if (compact) drawer = undefined;
    await tick();
    if (!currentModal && focusedPane === destinationPane && activeItem === path) focusNotePane(destinationPane);
  }

  async function openProjectSearchHit(root: string, { path, match }: ProjectSearchHit) {
    if (model.busy || recordingPhase) throw new Error(t('Finish the current project operation before opening a search result.'));
    if (model.vault?.root !== root) {
      const vault = await model.selectProjectFolder(root);
      if (!vault) return;
      await switchVault(root, path, vault);
      if (model.vault?.root !== root) throw new Error(model.error || t('Could not open the project.'));
    }
    const vault = model.vault;
    if (!model.entries.some((entry) => entry.path === path && entry.kind === 'note')) {
      await model.refreshTree();
      if (model.vault !== vault) return;
      if (!model.entries.some((entry) => entry.path === path && entry.kind === 'note')) {
        throw new Error(t('The note is no longer in the project.'));
      }
    }
    const index = focusedPane;
    await openSearchResult(path, match, index);
    await tick();
    if (!currentModal && model.vault === vault && panes[index]?.active === path) focusNotePane(index);
  }

  async function runPaletteEntry(entry: PaletteEntry, destination: ResultDestination = 'new-tab') {
    if (entry.unavailable || entry.file && destinationReason(entry.file, destination)) return;
    closeModal();
    try {
      if (entry.file) await openPaletteFile(entry.file, destination);
      else if (entry.category) await executePaletteCommand(entry);
      else await entry.run();
    }
    catch (error) { uiError = message(error); }
  }
</script>

<svelte:document onfullscreenchange={writingFullscreenChanged} onvisibilitychange={() => {
  refreshWritingDefaults();
  if (!desktopWindow && document.hidden) {
    if (mobileApp && recordingPhase === 'recording') recording?.stop();
    void model.flush();
  } else if (!document.hidden && model.vault?.synced) {
    void refresh();
  }
}} />
<svelte:window bind:innerWidth={viewportWidth} onkeydowncapture={shortcuts}
  onlanguagechange={loadInterfaceLanguage}
  oncontextmenucapture={(event) => event.preventDefault()} oncontextmenu={formContextMenu}
  ondragover={preventFileNavigation} ondrop={preventFileNavigation}
  onkeydown={dismissDrawer} onpointerdowncapture={dismissAutoSidebar}
  onafterprint={() => { if (!savingPrintPdf) releasePrintSurface(); }}
  onstorage={(event) => {
    if (event.key === systemPdfViewerKey || event.key === null) systemPdfViewer = loadEnabledPreference(systemPdfViewerKey);
    if (event.key === languagePreferenceKey || event.key === null) loadInterfaceLanguage();
    if (event.key === backupStorageKey || event.key === null) model.updateBackupSettings(loadBackupSettings(), false);
    community.syncGrantStorage(event.key);
    if (event.key === projectIconKey(vaultKey) || event.key === null) iconStorageRevision++;
    if (event.key === themeStorageKey) displayTheme({ ...loadTheme(), ...activeProjectSettings?.appearance });
    styleManager.syncStorage(event.key);
    if (event.key === recentVaultsStorageKey) recentVaults = loadRecentVaults();
    if (event.key === sampleProjectRootKey) sampleProjectRoot = loadSampleProjectRoot();
    if (event.key === favoriteVaultsStorageKey) favoriteVaults = loadFavoriteVaults();
    if (event.key === bookmarksStorageKey) bookmarks = loadBookmarks();
    if (event.key === commandActivityStorageKey) commandActivity = loadCommandActivity();
    if (event.key === namedCommandsStorageKey) namedCommands = loadNamedCommands();
    if (event.key === markdownLintKey || event.key === null) deviceMarkdownLint = loadEnabledPreference(markdownLintKey);
    if (event.key === accountPreferencesKey || event.key === null) writingDefaults.reload();
    if (event.key === rememberFoldedSectionsKey || event.key === null) rememberFoldedSections = loadEnabledPreference(rememberFoldedSectionsKey, true);
    if (event.key === namePastedImagesKey || event.key === null) namePastedImages = loadEnabledPreference(namePastedImagesKey);
    if (event.key === previewTablePastesKey || event.key === null) previewTablePastes = loadEnabledPreference(previewTablePastesKey);
    if (!activeProjectSettings) {
      if (event.key === keyboardStorageKey) keyboard = loadKeyboard();
      if (event.key === orderedListStorageKey || event.key === null) orderedLists = loadOrderedListSettings();
      if (event.key === imageAlignmentKey || event.key === null) imageAlignment = loadImageAlignment();
      if (event.key === pasteOptionsStorageKey || event.key === null) showPasteOptions = loadEnabledPreference(pasteOptionsStorageKey, true);
      if (event.key === autoCloseMarkdownKey || event.key === null) autoCloseMarkdown = loadEnabledPreference(autoCloseMarkdownKey, true);
      if (event.key === newFootnotePlacementKey || event.key === null) newFootnotePlacement = loadNewFootnotePlacement();
      if (event.key === footnotePromptKey || event.key === null) showFootnotePrompt = loadEnabledPreference(footnotePromptKey, true);
    }
    if (event.key === closeToTrayStorageKey || event.key === minimizeToTrayStorageKey || event.key === null) {
      closeToTray = loadEnabledPreference(closeToTrayStorageKey);
      minimizeToTray = loadEnabledPreference(minimizeToTrayStorageKey);
    }
    if (event.key === autoCheckAppUpdatesKey || event.key === autoInstallAppUpdatesKey || event.key === null) {
      autoCheckAppUpdates = loadEnabledPreference(autoCheckAppUpdatesKey);
      autoInstallAppUpdates = loadEnabledPreference(autoInstallAppUpdatesKey);
      checkDailyAppUpdate();
    }
    if (event.key === cleanPasteKey || event.key === null) cleanPasteEnabled = loadEnabledPreference(cleanPasteKey, true);
    if (event.key === null || event.key.startsWith(builtInSettingsPrefix)) builtInSettingsRevision++;
    if (event.key === sampleProjectStorageKey || event.key?.startsWith(sampleNoteStoragePrefix)) retargetVaultPaths(model.syncSamples());
  }}
  onfocus={() => { refreshWritingDefaults(); void checkEditorFile(true); void model.runScheduledBackups(); checkDailyAppUpdate(); }}
  ononline={() => refreshWritingDefaults(true)}
  onpagehide={() => { if (!desktopWindow) void model.flush(); }} />

{#snippet dockHandle(panel: Panel)}
  {#if !compact}
    <div class="dock-splitter" class:dock-splitter-start={layout.panels[panel].side === 'right'}>
      <ResizeHandle label={panel === 'explorer' ? t('Resize project sidebar') : t('Resize note sidebar')} controls={`dock-${panel}`}
        value={layout.panels[panel].autoHide ? layout.panels[panel].width : widths[panel]} {...sideLimits} reverse={layout.panels[panel].side === 'right'}
        onresize={(width) => resizePanel(panel, width)} oncommit={() => saveLayout(layout)} />
    </div>
  {/if}
{/snippet}

{#snippet paletteControl()}
  <button class="icon-button" data-tooltip={toolbarTooltip(t('Command palette'), 'palette')} aria-label={t('Command palette')} data-tour="commands"
    bind:this={paletteButton} onclick={() => openPalette()}><Command size={18} /></button>
{/snippet}

{#snippet customCommandButtons(location: PanelButtonLocation)}
  {#each layout.panelButtons.custom.filter((button) => button.location === location && button.visible) as button (button.id)}
    {@const command = panelCommands.get(button.command.id)}
    {@const Icon = command?.icon ?? Command}
    {@const label = commandButtonLabel(button)}
    {@const unavailable = command ? command.unavailable : t('Command unavailable in this workspace.')}
    {@const hint = command?.shortcut ? `${label} (${command.shortcut})` : label}
    <button type="button" class={location === 'status' ? 'plugin-status-button' : 'icon-button'} aria-label={label}
      data-tooltip={unavailable ? `${hint} · ${unavailable}` : hint} disabled={workspaceBusy || settingsTransferBusy || !!unavailable}
      onclick={() => runPanelCommand(button.command.id)}>
      {#if location === 'status'}{label}{:else}<Icon size={17} />{/if}
    </button>
  {/each}
{/snippet}

<svelte:head>
  {#if !desktop}<title>{windowTitle}</title>{/if}
</svelte:head>

{#snippet noteTabBar(current: NotePane, index: number)}
  <NoteTabs pane={current} id={paneUI[index].id} disabled={workspaceBusy}
    customTitle={(path) => pendingTitle?.path === path ? pendingTitle.title : pluginViewTitle(path)} iconFor={projectIconFor}
    badges={trustedPlugins.tabBadges.filter(({ paneId }) => paneId === paneUI[index].workspaceId)}
    label={panes.length === 1 ? t('Open files') : t('Open files in note pane {number}', { number: index + 1 })}
    paneNumber={showPaneTabBars ? index + 1 : undefined}
    emptyLabel={showPaneTabBars ? t('No open tabs') : model.vault?.name ?? t('Workspace')}
    focused={showPaneTabBars && index === focusedPane}
    onpickfile={canPickProjectFile ? () => { void openFilePicker(index); } : undefined}
    onopen={(path) => openFileTab(path, index)}
    onclose={(path) => activateTabs(closeTab(current, path), index)} onpin={(path) => setPane(index, pinTab(current, path))}
    oncontextmenu={(event, tab) => tabContextMenu(event, index, tab)}
    onsidebar={(side, mode) => setPane(index, { ...current, sidebars: { ...current.sidebars, [side]: mode } })}
    ondetach={mobileApp ? undefined : (path) => detachNoteTab(path, index)}
    onstep={(direction) => activateTabs(stepTab(current, direction), index)} onreopen={() => reopenTab(index)}
    onmovetab={(trigger, path) => moveTabFromMenu(trigger, path, index)}
    onclosepane={showPaneTabBars ? () => closeNotePane(index) : undefined} />
{/snippet}

<div class="workspace" inert={quietWorkspaceChange} class:mobile-workspace={mobileApp} class:focus-mode={singlePane} class:distraction-free={distractionFree} data-lode-part="workspace" data-status-bar={statusBar} class:status-hidden={statusBar === 'off' || layout.statusBarAutoHide} style:--workspace-columns={columns}
  class:default-writing-width={layout.editorWidth === 'default' && layout.readingWidth === 'standard'}
  style:--workspace-areas={`"topbar ${order.map(() => 'topbar').join(' ')}" "rail ${order.join(' ')}"`}
  style:--rail-width={`${railWidth}px`} style:--rail-space={`${railSpace}px`} style:--document-start={`${documentStart}px`}
  style:--sidebar-edge={`${!focusMode && layout.toolRail === 'auto' ? 5 : railSpace}px`}
  style:--workspace-reading-width={readingWidths[layout.readingWidth]} style:--workspace-editor-width={editorWidths[layout.editorWidth]}>
  <div class="workspace-bar" data-lode-part="workspace-bar" role="banner" aria-label={t('Workspace layout')} hidden={distractionFree}
    oncontextmenu={(event) => panelButtonContextMenu(event, 'header')}>
    <div class="workspace-tools">
      <button id="toggle-project-sidebar" type="button" class="icon-button" data-tooltip={toolbarTooltip(explorer ? t('Hide project sidebar') : t('Show project sidebar'), 'explorer')}
        aria-label={t('Toggle project sidebar')} aria-pressed={explorer} aria-controls={explorer || autoExplorer ? 'dock-explorer' : undefined}
        onclick={() => togglePanel('explorer')} oncontextmenu={(event) => sidebarContextMenu(event, 'explorer')}><PanelLeft size={17} class="mirror-in-rtl" /></button>
      {#if explorer && (!desktop || model.vault)}
        <div class="section-tabs vault-tabs" role="tablist" aria-label={t('Project sidebar views')}>
          {#each explorerTabs as tab (tab)}
            {@const Icon = explorerIcons[tab]}
            <button id={`tab-${tab}`} type="button" role="tab" aria-label={explorerLabels[tab]}
              data-tooltip={tab === 'search' ? toolbarTooltip(t('Search project'), 'vault-search') : explorerLabels[tab]}
              aria-controls={`panel-${tab}`} aria-selected={layout.explorerTab === tab}
              tabindex={layout.explorerTab === tab ? 0 : -1} onclick={() => tab === 'search' ? showVaultSearch() : showExplorer(tab)}
              onkeydown={(event) => sidebarKeys(event, explorerTabs, layout.explorerTab, showExplorer)}><Icon size={17} /></button>
          {/each}
        </div>
      {/if}
      {#if focusMode || !mobileApp && layout.toolRail === 'hidden'}
        {@render paletteControl()}
        {#if focusMode}
          <button class="icon-button" data-tooltip={toolbarTooltip(t('Leave focus mode'), 'toggle-focus-mode')} aria-label={t('Leave focus mode')} onclick={toggleFocusMode}><Maximize size={18} /></button>
        {/if}
      {/if}
    </div>
    <div class="workspace-center" class:custom-window-frame={customWindowFrame}>
      {#if !showPaneTabBars && !distractionFree}
        <div class="workspace-tabs">
          {#key paneUI[focusedPane]}
            {@render noteTabBar(pane, focusedPane)}
          {/key}
        </div>
      {/if}
      {#if !focusMode && layout.panelButtons.custom.some((button) => button.location === 'header' && button.visible)}
        <div class="workspace-plugin-actions" role="group" aria-label={t('Top bar custom buttons')}>
          {@render customCommandButtons('header')}
        </div>
      {/if}
      {#if customWindowFrame}<div class="window-drag-region" data-tauri-drag-region aria-hidden="true"></div>{/if}
    </div>
    <div class="workspace-tools">
      <div class="workspace-note-tools">
        {#if (toolbarPlugins.some(({ location }) => location === 'workspace') || trustedPlugins.widgets.some(({ location }) => location === 'workspace')) && !focusMode}
          <div class="workspace-plugin-actions" role="group" aria-label={t('Plugin actions')}>
            {#each trustedPlugins.widgets.filter(({ location }) => location === 'workspace') as widget (widget.key)}
              <TrustedPluginMount mount={widget.mount} path={activeItem} />
            {/each}
            {#each toolbarPlugins.filter(({ location }) => location === 'workspace') as { plugin, kind, contribution } (`${plugin.manifest.id}:${kind}:${contribution.id}`)}
              <button class="icon-button" data-tooltip={`${localizePluginLabel(plugin.manifest.name, !!plugin.official)}: ${localizePluginLabel(contribution.title, !!plugin.official)}`} aria-label={`${localizePluginLabel(plugin.manifest.name, !!plugin.official)}: ${localizePluginLabel(contribution.title, !!plugin.official)}`}
                disabled={workspaceBusy || settingsTransferBusy}
                onclick={() => kind === 'panel' ? openCommunityPanel(plugin, contribution)
                  : runCommunityCommand(plugin, contribution.id, undefined, true).catch((error) => uiError = message(error))}>
                {#if kind === 'panel'}<PanelsTopLeft size={17} />{:else}<Command size={17} />{/if}
              </button>
            {/each}
          </div>
        {/if}
        {#if note}
          {@const mode = views.find(({ id }) => id === view) ?? views[0]}
          {#if mobileApp}
            <button class="icon-button" id="mobile-edit-lock" type="button" aria-label={t('Read-only')} aria-pressed={editLocked}
              onclick={() => { editLocked = !editLocked; saveEnabledPreference(editLockKey, editLocked); }}>
              {#if editLocked}<Lock size={17} />{:else}<LockOpen size={17} />{/if}
            </button>
          {/if}
          {#if panelButtonVisible('find')}
            <button id="find-in-note-button" class="icon-button" type="button" data-tooltip={toolbarTooltip(t('Find in note'), 'find')} aria-label={t('Find in note')}
              disabled={workspaceBusy || view !== 'read' && !currentUI.blockFocus && !activeEditor} onclick={() => runPanelCommand('find')}><Search size={17} /></button>
          {/if}
          {#if panelButtonVisible('view')}
            {@const modeTitle = mode.id === 'split' ? t('Source and preview') : mode.title}
            <button id="note-view-button" type="button" class="icon-button menu-button" data-tooltip={t('Note view: {mode}', { mode: modeTitle })} aria-label={t('Note view: {mode}', { mode: modeTitle })}
              aria-haspopup="menu" aria-expanded={menuRequest?.trigger?.id === 'note-view-button'} disabled={workspaceBusy}
              onclick={(event) => toggleNoteViewMenu(event.currentTarget)}><mode.icon size={17} /><ChevronDown size={11} /></button>
          {/if}
        {/if}
      </div>
      <button id="toggle-note-sidebar" type="button" class="icon-button" data-tooltip={toolbarTooltip(linksPanel ? t('Hide note sidebar') : t('Show note sidebar'), 'sidebar')} aria-label={t('Toggle note sidebar')}
        aria-pressed={linksPanel} onclick={() => togglePanel('details')} oncontextmenu={(event) => sidebarContextMenu(event, 'details')}><PanelRight size={18} class="mirror-in-rtl" /></button>
      {#if customWindowFrame}<WindowControls onerror={(error) => uiError = message(error)} />{/if}
    </div>
  </div>

  {#if !singlePane && (mobileApp || layout.toolRail !== 'hidden')}
  <nav class="rail" class:auto-hide={!mobileApp && layout.toolRail === 'auto'} class:revealed={guidedTourOpen || menuRequest?.surface === 'rail'}
    data-lode-part="tool-rail" aria-label={t('Workspace tools')} oncontextmenu={(event) => panelButtonContextMenu(event, 'rail')}>
    <button class="icon-button" data-tooltip={toolbarTooltip(t('Workspaces'), 'workspaces')} aria-label={t('Workspaces')} data-tour="workspaces" disabled={workspaceBusy} onclick={showWorkspaces}><Layers size={19} /></button>
    {#if panelButtonVisible('split')}
      <button id="pane-layout-button" class="icon-button" type="button"
        data-tooltip={toolbarTooltip(t('Arrange note panes'), 'choose-pane-layout')} aria-label={t('Panes')}
        aria-haspopup="menu" aria-expanded={menuRequest?.trigger?.id === 'pane-layout-button'} disabled={workspaceBusy}
        onclick={(event) => togglePaneLayoutMenu(event.currentTarget)}><PaneLayoutIcon size={18} /></button>
    {/if}
    {@render paletteControl()}
    {#if desktop || mobileApp}
      <button class="icon-button" class:mobile-capture-button={mobileApp} data-tooltip={toolbarTooltip(t('Quick capture'), 'quick-capture')}
        aria-label={t('Quick capture')} data-tour="quick-capture" disabled={workspaceBusy} onclick={() => openCapture(undefined, true)}>
        <Inbox size={18} />
        {#if mobileApp}<span>{t('Capture')}</span>{/if}
      </button>
    {/if}
    {@render customCommandButtons('rail')}
    <div class="rail-spacer"></div>
    {#if showSync}
      <button class="icon-button sync-indicator" data-tooltip={desktopSyncLabel ? t('Lode Sync · {status}', { status: desktopSyncLabel }) : t('Lode Sync') }
        aria-label={t("Lode Sync")} aria-describedby={desktopSyncLabel ? 'project-sync-status' : undefined} aria-haspopup="dialog" data-tour="sync"
        onclick={() => showModal('lode-sync')}><Cloud size={18} />
        {#if desktopSyncLabel}<span class="visually-hidden" id="project-sync-status">{desktopSyncLabel}</span>{/if}
        {#if desktopSyncRound?.signInRequired}
          <span aria-hidden="true" class="sync-dot attention"></span>
        {:else if desktopSyncStatus && ['attention', 'offline', 'payment', 'subscription', 'review', 'working', 'current'].includes(desktopSyncStatus.kind)}
          <span aria-hidden="true" class="sync-dot" class:attention={desktopSyncStatus.kind !== 'working' && desktopSyncStatus.kind !== 'current'} class:pending={desktopSyncStatus.kind === 'working'}></span>
        {/if}
      </button>
    {/if}
    <button class="icon-button" data-tooltip={toolbarTooltip(t('Settings'), 'settings')} aria-label={t('Settings')} data-tour="settings" onclick={() => showModal('settings')}><Settings size={18} /></button>
    {#if !mobileApp}
      <button class="icon-button" data-tooltip={toolbarTooltip(t('Appearance'), 'appearance')} aria-label={t('Appearance')} onclick={() => openAppearance()}><Palette size={18} /></button>
      <button class="icon-button" type="button" data-tooltip={toolbarTooltip(t('Workspace layout settings'), 'layout')} aria-label={t('Layout')} aria-haspopup="dialog"
        onclick={() => showModal('layout')}><PanelsTopLeft size={18} /></button>
    {/if}
    {@render projectPickerControl()}
  </nav>
  {:else if !singlePane && !mobileApp}
    <div class="project-picker-corner">{@render projectPickerControl()}</div>
  {/if}

  {#if !singlePane && compact && drawer}
    <button class="drawer-scrim" aria-label={t('Close sidebar')} onclick={() => drawer = undefined}></button>
  {/if}

  {#if explorer || autoExplorer}
    <aside id="dock-explorer" class="explorer dock-panel" data-lode-part="explorer" data-side={layout.panels.explorer.side} data-drawer={compact ? '' : undefined}
      class:dock-right={layout.panels.explorer.side === 'right'} class:drawer={compact && explorer} class:auto-hide={autoExplorer}
      class:editor-edge={editorEdgeDocks.includes('explorer')}
      class:hide-editor-side-divider={!theme.editorSideDividers && editorEdgeDocks.includes('explorer')}
      class:revealed={explorer || menuRequest?.surface === 'explorer'} class:edge-top={sharedAutoEdge}
       style:--dock-width={`${compact ? 290 : layout.panels.explorer.width + previewWidth}px`} aria-label={t('Project sidebar')}
      oncontextmenu={(event) => sidebarContextMenu(event, 'explorer')}>
      {@render dockHandle('explorer')}
      {#if !desktop || model.vault}
        <div class="file-tree-options" role="group" aria-label={t("Project sidebar actions")}>
          <button type="button" class="icon-button small" aria-label={t("Go to note")} aria-haspopup="dialog"
            data-tooltip={toolbarTooltip(t('Go to note'), 'search-notes')} onclick={() => openPalette('notes')}><Search size={16} /></button>
          {#if layout.explorerTab === 'files'}
            {#if model.vault}
              <button type="button" class="icon-button small" aria-label={t('New note')} data-tooltip={toolbarTooltip(t('New note'), 'new')} disabled={workspaceBusy} onclick={() => openNewNoteDialog()}><FilePlus size={16} /></button>
              <button type="button" class="icon-button small" aria-label={t('New folder')} data-tooltip={toolbarTooltip(t('New folder'), 'new-folder')} disabled={workspaceBusy} onclick={() => openNewFolderDialog()}><FolderPlus size={16} /></button>
            {/if}
            <button id="file-sort-button" type="button" class="icon-button small" aria-label={t("Sort files and folders")}
              data-tooltip={t('Sort files and folders ({sort})', { sort: treeSortLabels[treePreferences.sort] })}
              aria-haspopup="menu" aria-expanded={menuRequest?.trigger?.id === 'file-sort-button'}
              onclick={(event) => toggleTreeSortMenu(event.currentTarget)}><ArrowDownWideNarrow size={16} /></button>
            <button type="button" class="icon-button small" aria-label={t('Folder previews')} data-tooltip={t('Folder previews')}
              aria-pressed={previewOpen} aria-controls={previewOpen ? 'folder-previews' : undefined}
              onclick={() => previewOpen ? folderPreview = undefined : showFolderPreview(parentPath(activeItem))}><Rows2 size={16} /></button>
            {#if model.vault}
              <button type="button" class="icon-button small" aria-label={t("Select files")} data-tooltip={t("Select files and folders")} aria-pressed={selectionCheckboxes}
                disabled={workspaceBusy} onclick={() => {
                  if (selectionCheckboxes) changeTreeSelection();
                  else {
                    selectionCheckboxes = true;
                    changeTreeSelection(selectedFiles ?? new Set());
                  }
                }}><ListChecks size={16} /></button>
            {/if}
            {#if hiddenFolders.size}
              {@const showLabel = hasHiddenNotes ? t('Show hidden items') : t('Show hidden folders')}
              <button type="button" class="icon-button small" data-tooltip={showHiddenFolders ? (hasHiddenNotes ? t('Hide hidden items') : t('Hide hidden folders')) : showLabel} aria-label={showLabel}
                aria-pressed={showHiddenFolders} onclick={toggleShowHidden}><EyeOff size={16} /></button>
            {/if}
          {/if}
        </div>
        <div id="panel-files" class="sidebar-content files-panel" role="tabpanel"
          aria-labelledby={explorer ? 'tab-files' : undefined} aria-label={explorer ? undefined : explorerLabels.files} hidden={layout.explorerTab !== 'files'}>
          {#if !desktop || model.vault}
            {#key vaultKey}
              <ProjectPathBar bind:this={projectPathBar} entries={model.entries} activePath={activeItem} rootName={projectName}
                disabled={model.busy} ongo={openProjectPath} />
            {/key}
          {/if}
          {#if gitSyncState}
            <div class="files-git-status" class:status-warning={gitSyncState === 'error' || gitSyncState === 'paused'} role="status">
              {gitSyncLabels[gitSyncState]}
            </div>
          {/if}
          {#if selectedFiles}
            <div class="file-selection">
              <button class="secondary" disabled={!selectedFiles.size || workspaceBusy} onclick={() => openMoveDialog([...selectedFiles ?? []])}>{t('Move selected ({count})', { count: selectedFiles.size })}</button>
              <button class="secondary" id="file-selection-actions" disabled={!selectedEntries.length || workspaceBusy} aria-haspopup="menu"
                aria-expanded={menuRequest?.trigger?.id === 'file-selection-actions'}
                onclick={(event) => toggleButtonMenu(event.currentTarget, t('Selection actions'), [treeSelectionActions(selectedEntries)], 'explorer')}>{t('Selection actions')}</button>
              <button class="secondary" disabled={!selectedMarkdownPaths.length || workspaceBusy} onclick={() => openMarkdownFormatting()}>{t('Format selected')}</button>
              {#if desktop}<button class="secondary" disabled={!selectedMarkdownPaths.length || workspaceBusy || exportBusy} onclick={() => openGroupExport(selectedMarkdownPaths)}>{t('Export PDF')}</button>{/if}
              <button class="icon-button small" title={t('Clear selection')} aria-label={t('Clear selection')} disabled={workspaceBusy} onclick={() => changeTreeSelection()}><X size={15} /></button>
            </div>
          {/if}
          <div class="files-browser" class:with-previews={previewOpen} class:previews-beside={previewWidth > 0} style:--folder-preview-width={`${previewWidth}px`}>
            {#key vaultKey}
              <VaultTree entries={treeEntries} active={activeItem} rootName={projectName} rootPath={model.vault?.root}
                contextPath={menuRequest?.surface === 'explorer' ? menuRequest.row : undefined} disabled={workspaceBusy} {selectedFiles} sort={treePreferences.sort}
                {folderSorting} {hiddenFolders} {folderNotes} reveal={revealFolder} touch={mobileApp} checkboxes={selectionCheckboxes} onselection={changeTreeSelection}
                badges={trustedPlugins.fileTreeBadges} gitChanges={gitFileChanges} iconFor={projectIconFor} pluginDropTarget={(path, source) => trustedPlugins.findDropTarget(path, source)}
                onselect={selectFromTree} onfolder={previewOpen ? showFolderPreview : undefined}
                oncontextmenu={treeContextMenu} onrootmenu={treeRootContextMenu} onmove={moveTreeEntry} onreorder={reorderTreeEntry} />
            {/key}
            {#if previewOpen}
              {#key previewFolder}
                <FolderPreviews folder={previewFolder} rootName={projectName} entries={treeEntries} {model}
                  sort={folderSorting.get(previewFolder)?.sort ?? treePreferences.sort} order={folderSorting.get(previewFolder)?.order}
                  active={activeItem} disabled={workspaceBusy} onopen={selectFromTree} />
              {/key}
            {/if}
          </div>
        </div>
        <div id="panel-search" class="sidebar-content" role="tabpanel"
          aria-labelledby={explorer ? 'tab-search' : undefined} aria-label={explorer ? undefined : explorerLabels.search} hidden={layout.explorerTab !== 'search'}>
          {#if layout.explorerTab === 'search'}
            <VaultSearch bind:this={vaultSearch} {model} client={searchClient} {vaultKey} hiddenFolders={treePreferences.hidden} {bookmarkIds} savedSearches={savedProjectSearches}
               bind:query={vaultQuery} bind:matchCase={vaultSearchMatchCase} resultAddon={searchResultAddon}
              onopentab={(query, matchCase) => openSearchTab({ query, matchCase, blocks: false })}
              onopenfeed={openNoteFeed}
              onopen={openSearchResult} oncontextmenu={searchResultContextMenu} onbookmark={toggleBookmark} oncopy={copy} onrefresh={refresh} onocrsetup={() => showModal('paste')} />
          {/if}
        </div>
        <div id="panel-bookmarks" class="sidebar-content" role="tabpanel"
          aria-labelledby={explorer ? 'tab-bookmarks' : undefined} aria-label={explorer ? undefined : explorerLabels.bookmarks} hidden={layout.explorerTab !== 'bookmarks'}>
          {#if layout.explorerTab === 'bookmarks'}
            {#key vaultKey}
              <BookmarksPanel entries={projectBookmarks} disabled={workspaceBusy} onopen={openBookmark}
                importDisabled={!model.vault || bookmarkImportBusy} onimport={importProjectBookmarks}
                onremove={toggleBookmark} ongroup={updateBookmarkGroup} onremovegroup={removeBookmarkGroup} onmove={moveBookmark}
                oncontextmenu={bookmarkContextMenu} onsearch={updateSearchBookmark} notes={model.notes} savedSearches={savedProjectSearches} />
            {/key}
          {/if}
        </div>
        <div id="panel-tags" class="sidebar-content" role="tabpanel"
          aria-labelledby={explorer ? 'tab-tags' : undefined} aria-label={explorer ? undefined : explorerLabels.tags} hidden={layout.explorerTab !== 'tags'}>
          {#if layout.explorerTab === 'tags'}
            {#key vaultKey}
              <TagBrowser projectTags={model.tagBranches} {activePath} bind:scope={tagScope} selected={selectedTag}
                indexing={model.indexing} canRename={Boolean(model.vault)} canApply={Boolean(note && note.outsideVersion === undefined)} disabled={workspaceBusy}
                colors={browserTagColors} loadDates={tagNoteDates} oncolor={colorTags} onmove={openTagMove} onapply={applySelectedTags}
                onselect={(name) => selectedTag = name} onopen={(path) => selectFromTree({ kind: 'note', path })}
                onpage={openTagPage} onrename={openTagRename} onmenu={tagContextMenu} />
            {/key}
          {/if}
        </div>
      {:else}
        <p class="panel-empty">{projectName}</p>
      {/if}
    </aside>
  {/if}

  {#snippet pluginDock(side: CommunityDockSide)}
    {@const session = dockedCommunity[side]}
    {#if session && !compact && !singlePane && !focusMode}
      <aside class="community-dock" data-side={side} aria-label={session.title}>
        <header>
          <strong>{session.title}</strong>
          <button class="icon-button small" aria-label={t('Close {title}', { title: session.title })} onclick={() => setCommunityDock(side)}><X size={16} /></button>
        </header>
        {#key session}<CommunityPanel run={session.run} onrender={session.onrender} />{/key}
      </aside>
    {/if}
  {/snippet}

  <main class="document" data-lode-part="document">
    {#each community.performanceAlerts as alert (alert.id)}
      {#if alert.project === vaultKey}
        {@const plugin = activeCommunity.find(({ manifest }) => manifest.id === alert.id)}
        <div class="notice">
          <span role="alert">{t('{plugin} blocked the interface {count} times within one minute (longest: {duration} ms).', {
            plugin: localizePluginLabel(alert.name, !!plugin?.official), count: alert.count, duration: Math.ceil(alert.longestMs),
          })}</span>
          <div class="actions">
            <button type="button" class="secondary" onclick={(event) => viewPluginLogs(alert.id, event.currentTarget)}>{t('View plugin logs')}</button>
            {#if plugin && alert.project}
              <button type="button" class="secondary" onclick={() => disableSlowPlugin(alert.id, alert.project)}>{t('Disable for this project')}</button>
            {/if}
            <button type="button" class="icon-button small" aria-label={t('Dismiss plugin performance alert')} onclick={() => community.dismissPerformanceAlert(alert.id)}><X size={16} /></button>
          </div>
        </div>
      {/if}
    {/each}
    {#if showSync && desktopSyncRound?.signInRequired}
      <div class="notice">
        <span role="status">{syncSignInLabel}</span>
        <button type="button" class="sync-sign-in-button" aria-haspopup="dialog" onclick={(event) => showModal('lode-sync', event.currentTarget)}>{t('Sign in again')}</button>
      </div>
    {/if}
    {#if importingAttachments}<div class="notice" role="status">{t('Saving attachments…')}</div>{/if}
    {#if recordingPhase}
      <div class="notice">
        <span role="status">{recordingPhase === 'permission' ? t('Requesting microphone access…') : recordingPhase === 'saving' ? t('Saving audio recording…') : t('Recording audio for {note}…', { note: noteTitle(recordingNote) })}</span>
        {#if recordingPhase === 'recording'}<button onclick={() => recording?.stop()}>{t('Stop recording')}</button>{/if}
      </div>
    {/if}

    {#if uiError || model.error || model.recoveryError}
      <div class="notice" role="alert">
        <span>{uiError || model.error || model.recoveryError}</span>
        <button class="icon-button small" aria-label={t("Dismiss message")} onclick={() => { uiError = ''; model.error = ''; model.recoveryError = ''; }}><X size={16} /></button>
      </div>
    {/if}

    <div class="document-with-plugin-docks">
      {@render pluginDock('left')}
    <div class="document-panes" bind:this={notePanes} class:multiple={panes.length > 1} class:stack-notes={notePanesStacked}
      style:grid-template-columns={singlePane ? undefined : trustedGrid?.columns}
      style:grid-template-rows={singlePane ? undefined : trustedGrid?.rows}>
      {#each panes as current, index (paneUI[index])}
        {@const ui = paneUI[index]}
        {@const id = ui.id}
        {@const document = model.documents.get(current.active)}
        {@const pluginTab = communityTabs.get(current.active)}
        {@const searchTab = current.active.startsWith(searchTabPrefix) ? searchTabs[current.active] : undefined}
        {@const trustedView = trustedPlugins.views.find(({ path }) => path === current.active)}
         {@const searchLocation = ui.attachmentMatch?.location}
         {@const viewer = (searchLocation?.kind === 'plugin' && trustedFileViewer(current.active, searchLocation.owner))
           || trustedFileViewer(current.active)}
        {@const fileView = !trustedView && !viewer ? attachmentPluginPanel(current.active) : undefined}
        {@const mode = current.view ?? layout.view}
        {@const colors = theme.headings[JSON.stringify([theme.mode, vaultKey, current.active])]}
        {@const coloredSections = colors && document ? document.outline ?? [] : []}
        {@const activeTab = current.tabs.findIndex((tab) => tab.path === current.active)}
        {@const leftSidebar = current.sidebars?.left}
        {@const rightSidebar = current.sidebars?.right}
        <section class="document-pane" data-lode-part="note-pane" data-active={index === focusedPane ? '' : undefined} aria-label={t('Note pane {number}', { number: index + 1 })} tabindex="-1"
          style:grid-area={singlePane ? undefined : trustedGrid?.areas[index]}
          onfocusin={(event) => trackNotePaneFocus(event, index)}
          onpointerdown={(event) => trackNotePaneFocus(event, index)}>
          {#if showPaneTabBars}
            {@render noteTabBar(current, index)}
          {/if}
          {#if document && noteHasSyncConflict(current.active)}
            <div class="notice">
              <span>{t('This note has saved sync conflicts.')}</span>
              <button type="button" class="secondary" aria-haspopup="dialog"
                onclick={(event) => openSyncNoteConflict(current.active, event.currentTarget)}>{t('Resolve conflict')}</button>
            </div>
          {/if}
          <div class="pane-content" id={id + '-content'} data-trusted-plugin-view={trustedView?.scope ?? trustedView?.path}
            role={current.active ? (distractionFree ? 'region' : 'tabpanel') : undefined}
            class:has-left-sidebar={!singlePane && leftSidebar === 'shown'}
            class:has-right-sidebar={!singlePane && rightSidebar === 'shown'}
            aria-label={distractionFree && document ? noteTitle(document.active) : undefined}
            aria-labelledby={current.active && !distractionFree ? id + '-tab-' + activeTab : undefined}
            oncontextmenu={(event) => customViewContextMenu(event, current.active, index)}>
             {#if leftSidebar}
               <aside class="pane-sidebar pane-sidebar-left" class:auto-hide={leftSidebar === 'auto'}
                 hidden={singlePane || leftSidebar === 'hidden'} aria-label={t('Files in note pane {number}', { number: index + 1 })}>
                 <h2>{t('Files')}</h2>
                 {#if !desktop || model.vault}
                   {#key vaultKey}
                     <VaultTree entries={treeEntries} active={current.active} disabled={workspaceBusy} sort={treePreferences.sort}
                        {folderSorting} {hiddenFolders} {folderNotes}
                       iconFor={projectIconFor} onselect={(entry) => openFileTab(entry.path, index, panes, 'pane')} />
                   {/key}
                 {:else}
                   <p class="panel-empty">{t('Open a project to see its files.')}</p>
                 {/if}
               </aside>
             {/if}
              {#if searchTab}
                {#key searchTab}
                  <SearchEmbed context={searchEmbeds[index]} tab={searchTab} blocks={searchTab.blocks} origin={searchTab.origin} />
                {/key}
              {:else if trustedView || viewer}
               {#if !trustedView?.managed || !singlePane || index === focusedPane}
                   <TrustedPluginMount mount={trustedView?.mount ?? viewer!.mount} path={current.active}
                     destination={viewer ? ui.pluginDestination : undefined} content />
               {/if}
             {:else if pluginTab || fileView}
               {@const panel = pluginTab ?? fileView!}
                {#key panel}<CommunityPanel run={panel.run} onrender={panel.onrender} />{/key}
             {:else if document}
              {#if document.fileUnavailable}
                <div class="notice" role="status">
                  <span>{t('This note is currently unavailable on disk.')}</span>
                  <button disabled={workspaceBusy} onclick={() => document.checkOutsideEdit(true)}>{t('Retry')}</button>
                  {#if document.dirty}<button onclick={() => copy(document.draft)}>{t('Copy draft')}</button>{/if}
                </div>
              {:else if document.outsideVersion === null}
                <div class="notice" role="status">
                  <span>{t('This note was moved or deleted outside Lode.')}</span>
                  <button disabled={workspaceBusy} onclick={() => resolveMissingNote('copy', document, index)}>{t('Save as copy')}</button>
                  <button disabled={workspaceBusy} onclick={() => resolveMissingNote('discard', document, index)}>{t('Discard')}</button>
                </div>
              {:else if document.outsideVersion !== undefined}
                <div class="notice" role="status">
                  <span>{t('This note also changed outside Lode.')}</span>
                  <button disabled={workspaceBusy} onclick={() => resolveConflict('mine', document)}>{t('Keep my edits')}</button>
                  <button disabled={workspaceBusy} onclick={() => resolveConflict('outside', document)}>{t('Use the other version')}</button>
                  <button disabled={workspaceBusy} onclick={() => { focusedPane = index; void showModal('compare'); }}>{t("Compare")}</button>
                </div>
              {:else if document.recoveredDraft && !document.recoveryError}
                <div class="notice" role="status">
                  <span>{t('An unsaved draft is available.')}</span>
                  <button onclick={() => { focusedPane = index; void openRecovery(document.active); }}>{t("File Recovery")}</button>
                  <button class="icon-button small" aria-label={t("Dismiss draft message")} onclick={() => document.recoveredDraft = false}><X size={16} /></button>
                </div>
              {/if}
              {#if document.exceedsSyncLimit}
                <div class="notice" role="status">
                  <span>{syncedNoteLimit} {t("Shorten this draft before saving.")}</span>
                  <button onclick={() => copy(document.draft)}>{t('Copy draft')}</button>
                </div>
              {/if}
              {#if document.saveError || (document.recoveryError && currentModal !== 'compare')}
                <div class="notice" role="alert">
                  <span>{document.saveError || document.recoveryError}</span>
                  {#if document.saveError}
                    <button onclick={() => document.flush()}>{t('Retry save')}</button>
                    <button onclick={() => copy(document.draft)}>{t('Copy draft')}</button>
                    <button onclick={() => reload(document).catch((error) => uiError = message(error))}>{t('Reload')}</button>
                  {:else}
                    <button class="icon-button small" aria-label={t("Dismiss message")} onclick={() => document.recoveryError = ''}><X size={16} /></button>
                  {/if}
                </div>
              {/if}

               {@const title = displayedNoteTitle(document.active)}
               {@const titleIcon = projectIconFor(document.active, 'note')}
               {@const cover = noteCover(frontmatter(document.draftSnapshot)?.text ?? '')}
               {@const editorKey = { document, revision: document.documentRevision }}
               {@const blockFocus = ui.blockFocus?.document === document ? ui.blockFocus : undefined}
               {@const onrename = editLocked ? undefined : (title: string) => renameInlineTitle(document, title)}
               {@const previewOptions = {
                  path: document.active, vault: model.vault, resolver: model.resolver, saveBlockEmbed: editLocked ? undefined : saveBlockEmbed, pluginSyntax, pluginSerializers,
                 searchEmbeds: searchEmbeds[index], baseEmbeds: baseEmbeds[index],
                  canvasEmbeds: canvasEmbeds?.[index], pluginRenderer: communityRenderer, postprocess: postprocessMarkdown,
                 trustedMarkdown, listPattern,
               }}
               {#snippet coverHeader()}
                 {#if cover && model.vault && !distractionFree}
                   {@const path = model.resolver.resolve(document.active, { target: cover.target, wiki: false })}
                   <NoteCover vault={model.vault} path={path && imageType(path) ? path : undefined} position={cover}
                     disabled={editLocked || !canEditCover(document)} onchoose={() => openNoteCover(index)}
                     onposition={(position) => changeNoteCover(document, cover.target, position)}
                     onremove={() => changeNoteCover(document, cover.target)} />
                 {/if}
               {/snippet}
               {#if !singlePane && (toolbarPlugins.some(({ location }) => location === 'note') || trustedPlugins.widgets.some(({ location }) => location === 'note'))}
                 <div class="workspace-plugin-actions note-plugin-actions" role="group" aria-label={t("Note plugin actions")}>
                   {#each trustedPlugins.widgets.filter(({ location }) => location === 'note') as widget (widget.key)}
                     <TrustedPluginMount mount={widget.mount} path={document.active} />
                   {/each}
                   {#each toolbarPlugins.filter(({ location }) => location === 'note') as { plugin, kind, contribution } (`${plugin.manifest.id}:${kind}:${contribution.id}`)}
                     <button type="button" class="icon-button" title={localizePluginLabel(contribution.title, !!plugin.official)} aria-label={localizePluginLabel(contribution.title, !!plugin.official)}
                       disabled={workspaceBusy || settingsTransferBusy}
                       onclick={() => {
                         focusedPane = index;
                         if (kind === 'panel') void openCommunityPanel(plugin, contribution);
                         else void runCommunityCommand(plugin, contribution.id, { path: document.active, useSelection: true }, true)
                           .catch((error) => uiError = message(error));
                       }}><Command size={16} /></button>
                   {/each}
                 </div>
               {/if}
               {#if !focusMode && !distractionFree && relationshipGraph}
                 <NoteRelationships graph={relationshipGraph} path={document.active} disabled={workspaceBusy}
                   onopen={(path) => openRelationship(path, index)} />
               {/if}
               {#if blockFocus}
                 {@const block = resolveBlockFocus(blockFocus)}
                 <section class="block-focus-pane" aria-label={t("Focused block")} data-lode-part="block-focus">
                   <div class="block-focus-toolbar">
                     <button class="secondary" onclick={() => leaveBlockFocus(index)}>{t("Back to full note")}</button>
                     {#if block}
                       <button class="secondary" disabled={workspaceBusy} onclick={() => leaveBlockFocus(index, true)}>{t("Edit in note")}</button>
                       <button class="secondary" disabled={workspaceBusy} onclick={() => copyFocusedBlock(index, blockFocus)}>{t("Copy block link")}</button>
                     {/if}
                   </div>
                   {#if block}
                      <Preview {...previewOptions} readNote={readPreviewNote} source={document.draft} sanitizedMarkup={withMarkdownSerializers(pluginSerializers, block.render)}
                       onclosefind={readingFind?.ui === ui && readingFind.path === document.active ? () => closeReadingFind(index) : undefined}
                       onnavigate={(link) => navigate(link, index)} oncontextmenu={(event, target) => previewContextMenu(event, index, target)}>
                       <section class="block-backlinks" aria-label={t("Block backlinks")}>
                         <h2 class="link-group-title">{t("Block backlinks")}</h2>
                         {#if block.id === undefined}
                           <p class="panel-empty">{t("Copy a block link to make this block linkable.")}</p>
                         {:else}
                           {#await loadNoteLinks()}
                             <p class="panel-empty" role="status">{t("Loading links…")}</p>
                           {:then { default: NoteLinks }}
                             {#key block.id}
                               <NoteLinks {model} disabled={workspaceBusy} path={document.active} mode="backlinks" block={block.id} onjump={(entry) => {
                                 focusedPane = index;
                                 return jumpToOccurrence(entry);
                               }} onnavigate={(link) => navigate(link, index)}
                                 oncontextmenu={(event, actions) => openContextMenu(event, [actions])} />
                             {/key}
                           {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
                         {/if}
                       </section>
                     </Preview>
                   {:else}
                     <p class="panel-empty" role="status">{t("The focused block changed or was removed. Reopen it from the note.")}</p>
                   {/if}
                 </section>
               {/if}
               {#if !editLocked && !blockFocus && document.draftDocument.length === 0}
                 <div class="add-yaml-prompt">
                   <button class="secondary" type="button" disabled={workspaceBusy || document.outsideVersion !== undefined}
                     onclick={() => openAddYaml(index)}><Plus size={15} /> {t("Add YAML")}</button>
                 </div>
               {/if}
               <div class="note-panes" role="presentation" data-lode-part="note" data-note-view={mode} data-note-path={document.active} hidden={!!blockFocus} class:split={mode === 'split'} class:stacked={stacked || (panes.length > 1 && viewportWidth < 1200)}
                ondragover={dragAttachmentOver} ondrop={(event) => dropAttachments(event, document, index)}
                style:--source-share={layout.splitShare + 'fr'} style:--preview-share={100 - layout.splitShare + 'fr'}>
                {#if mode !== 'read'}
                  <div id={id + '-editor'} class="editor-pane" data-lode-part="editor-pane" role="presentation" inert={model.busy && !pendingTitle}
                    oncontextmenu={(event) => editorContextMenu(event, index)}>
                    {#await loadEditor()}
                      <p class="pane-placeholder">{t("Opening editor…")}</p>
                    {:then { default: Editor }}
                      {#key editorKey}
                          <Editor bind:this={ui.editor} value={document.draftDocument} readonly={editLocked} {title} {titleIcon} cover={coverHeader} {onrename} live={mode === 'live'} fileChangePending={model.managingFiles}
                          quietFileChange={quietWorkspaceChange} {analyzeFootnotes} {newFootnotePlacement} {showFootnotePrompt}
                           showLineNumbers={layout.lineNumbers && !distractionFree} showFoldArrows={layout.foldArrows && !distractionFree}
                           {rememberFoldedSections}
                          toolbar={singlePane ? 'hidden' : layout.formattingToolbar}
                          showInsert={panelButtonVisible('insert')} insertMenuOpen={menuRequest?.row === id && !!menuRequest.trigger}
                          toolbarMenuOpen={menuRequest?.surface === 'formatting' && menuRequest.row === id}
                          oninsertmenu={(trigger) => toggleInsertMenu(trigger, index)}
                          ontoolbarmenu={(event) => panelButtonContextMenu(event, 'formatting', id)}
                          typewriter={layout.typewriter} distractionFree={distractionFree && index === focusedPane}
                          writingContext={layout.writingContext} writingFocus={layout.writingFocus}
                             {...previewOptions} readNote={readLivePreviewNote} noteSource={livePreviewNoteSource}
                             pluginEditor={communityEditor} heading={ui.heading} {markdownLint} {markdownFormatOptions} {showPasteOptions} {previewTablePastes} {autoCloseMarkdown} taskEdit={trustedPlugins.editTask}
                             onpasteoptionschange={setShowPasteOptions}
                           headingColors={colors && new Map(coloredSections.flatMap((section) => colors[section.id] ? [[section.from, colors[section.id]]] : []))}
                           caret={caretPreferences} typography={theme.typography} {keyboard} {pdfOcr} ontoggleoverwrite={() => updateCaret({ overwrite: !caretPreferences.overwrite })}
                          oncommanderror={(error) => uiError = message(error)}
                          onfindreplace={() => { focusedPane = index; return openFindReplace(index); }}
                          onattach={(files, insert) => importAttachments(document, files, insert)}
                          imagePasteFolder={namePastedImages ? attachmentFolder(document.active, treePreferences.attachments) : undefined}
                          attachmentLink={(path) => noteAttachmentLink(document.active, path)}
                          oncopy={copy} {slashTemplates} oninserttemplate={(slash, path) => {
                            focusedPane = index;
                            return path ? openNamedTemplate(path, slash) : openInsertTemplate(slash);
                          }}
                          oninsertemoji={() => openEmojiPicker(index)}
                          oninsertfootnote={() => { focusedPane = index; return openNamedFootnote(); }}
                          onchange={(update, changes) => { ui.heading = undefined; changeEditorNote(document, update, changes); }}
                          onselection={(position, counts) => { ui.cursor = position; ui.editorSelection = counts; }}
                          onnavigate={(link) => navigate(link, index)}
                          onwikisuggestions={(query, signal) => model.wikiSuggestions(document.active, query, signal,
                            index === focusedPane ? () => sections.map(({ title }) => title) : undefined)}
                          oncreatelink={(path) => createLinkedNote(path, index)} onpaste={pasted} transform={pasteTransform} />
                      {/key}
                    {:catch error}
                      <p class="pane-placeholder">{message(error)}</p>
                    {/await}
                  </div>
                {/if}
                {#if mode === 'split'}
                  <ResizeHandle label={t("Resize source pane")} controls={id + '-editor'}
                    orientation={stacked || (panes.length > 1 && viewportWidth < 1200) ? 'horizontal' : 'vertical'}
                    value={layout.splitShare} {...splitLimits} proportional onresize={(splitShare) => layout = { ...layout, splitShare }}
                    oncommit={() => saveLayout(layout)} />
                {/if}
                 {#if mode === 'read' || mode === 'split'}
                   {#key document}
                     {#snippet readingPreview(onnavigate: (link: VaultLink) => void)}
                        <Preview {...previewOptions} readNote={readPreviewNote} source={document.draftSnapshot} title={mode === 'read' ? title : undefined} {titleIcon} cover={coverHeader} {onrename} heading={ui.heading}
                      renderInBackground={renderLargePreview} afterEditor={mode === 'split' && document.draftSnapshot.length >= backgroundNoteLength ? loadEditor() : undefined}
                      tasksDisabled={editLocked || workspaceBusy} ontoggletask={(source, offset, checked) => togglePreviewTask(document, index, source, offset, checked)}
                      onclosefind={!blockFocus && mode === 'read' && readingFind?.ui === ui && readingFind.path === document.active
                        ? () => closeReadingFind(index) : undefined}
                      headingColors={colors && new Map(coloredSections.flatMap((section, index) => colors[section.id] ? [[index, colors[section.id]]] : []))}
                      onselection={(text) => {
                        ui.previewSelection = selectionCounts(text);
                        if (ui.previewSelection) ui.editorSelection = undefined;
                      }}
                       {onnavigate} oncontextmenu={(event, block, imageOffset) => previewContextMenu(event, index, block, imageOffset)} />
                     {/snippet}
                     {#if mode === 'read' && ui.slidingNotes && !distractionFree}
                       <ReadingTrail options={{ ...previewOptions, readNote: readPreviewNote, renderInBackground: renderLargePreview }}
                         rtl={language.rtl} disabled={workspaceBusy} onnavigate={(link) => navigate(link, index)}
                         onopen={(path, fragment) => openFileAtFragment(path, fragment, index)} onerror={notify} children={readingPreview} />
                     {:else}
                       {@render readingPreview((link) => navigate(link, index))}
                     {/if}
                   {/key}
                {/if}
              </div>
             {:else if current.active && !current.active.startsWith(pluginTabPrefix) && !isMarkdown(current.active) && model.vault}
              {#key JSON.stringify([vaultKey, current.active])}
                {#if isBase(current.active)}
                  {#await loadBaseFile()}
                    <p class="pane-placeholder" role="status">{t("Opening base…")}</p>
                  {:then { default: BaseFile }}
                    <BaseFile {model} path={current.active} viewRequest={ui.baseView} pluginPanel={basePluginPanel} pluginViews={pluginBaseViews}
                      liveViews={trustedPlugins.baseViews} functions={trustedPlugins.baseFunctions}
                      onopen={(path) => openFileTab(path, index)} oncopy={copy} />
                  {:catch}
                    <p class="pane-placeholder" role="alert">{t("Could not load Bases.")}</p>
                  {/await}
                {:else if isCanvas(current.active) && canvasViewer}
                  <TrustedPluginMount path={current.active} content mount={(root, { path, signal }) =>
                    canvasViewer.mount(root, { path, signal, embedded: false,
                      open: (target, subpath) => openFileAtFragment(target, linkFragment(subpath ?? ''), index),
                      navigate: canvasNavigation[index].navigate, copy })} />
                {:else}
                    <NoteAttachment path={current.active} vault={model.vault} match={ui.attachmentMatch} pdfLink={ui.pdfLink} mediaTime={ui.mediaTime}
                     imageRevision={model.attachmentRevisions.get(current.active)}
                     imageActions={imageType(current.active) ? trustedMenuActions('attachment', current.active, index) : undefined}
                     onaction={chooseContextAction}
                     oncopy={(markdown) => copy(markdown, false)}
                     onedit={looseFileViewer && ((vault, path, text, refresh) => looseFileViewer?.editProjectText(vault, path, text, refresh))}
                     oncontextmenu={(event, actions) => openContextMenu(event, [
                       [...externalAttachmentActions(current.active), ...actions], projectPathActions(current.active),
                     ])} />
                {/if}
              {/key}
             {:else if desktopWindow && !model.vault}
               {#if desktopStartupPending}
                 <p class="pane-placeholder" role="status">{t('Loading…')}</p>
               {:else}
                 <div class="project-picker-start">
                   <ProjectPicker inline recent={recentVaults} favorites={favoriteVaults} current={null}
                     {desktop} busy={workspaceBusy} error={modalError} onopen={switchVault} onfavorite={favoriteProject}
                     onnewwindow={openInNewProjectWindow} onactions={openRecentProjectActions} onsample={openSampleProject} />
                 </div>
               {/if}
             {:else}
               <div class="empty-state full" class:empty-note-pane={!current.active && (!desktop || !!model.vault)}>
                {#if desktop && !model.vault}
                  <h1>{t("Open a project")}</h1>
                  <p>{t("A project is a folder of Markdown notes and attachments.")}</p>
                  <div class="empty-state-actions">
                    <button class="primary" disabled={workspaceBusy || mobileProjectBusy} onclick={openFolder}>{t("Choose project")}</button>
                    <button class="secondary" disabled={workspaceBusy || mobileProjectBusy} onclick={openSampleProject}>{t("Open sample project")}</button>
                  </div>
                {:else if !current.active}
                  <h1>{model.vault && !model.notes.length ? t('No notes in this project') : t('Open a note')}</h1>
                  <div class="empty-state-actions">
                    {#if model.vault}
                      <button class="primary" disabled={workspaceBusy} onclick={() => { focusedPane = index; void openNewNoteDialog(); }}>{t("New note")}</button>
                    {/if}
                    <button class={model.vault ? 'secondary' : 'primary'} disabled={workspaceBusy} onclick={() => { focusedPane = index; void openPalette('notes'); }}>{t("Find a note")}</button>
                  </div>
                {:else}
                  <h1>{t("Note unavailable")}</h1>
                  <p>{t("Try another tab or open a note from Files.")}</p>
                  <button class="primary" disabled={workspaceBusy} onclick={() => { focusedPane = index; void openPalette('notes'); }}>{t("Find a note")}</button>
                {/if}
              </div>
            {/if}
            {#if rightSidebar}
              <aside class="pane-sidebar pane-sidebar-right" class:auto-hide={rightSidebar === 'auto'}
                hidden={singlePane || rightSidebar === 'hidden'} aria-label={t('Outline in note pane {number}', { number: index + 1 })}>
                <h2>{t("Outline")}</h2>
                <div class="sidebar-content">
                  {#if document}
                    {@const paneSections = document.outline ?? []}
                    <Outline sections={paneSections} source={layout.outlineWordCounts ? document.draftSnapshot : undefined} readonly
                      updating={document.outlineUpdating} selected={headingAtCursor(paneSections, ui.cursor)}
                      onjump={(section, headingIndex) => { if (!model.busy) jumpFromDocumentOutline(section, headingIndex, document, ui); }} />
                  {:else}
                    <p class="panel-empty">{t("Open a note to see its outline.")}</p>
                  {/if}
                </div>
              </aside>
            {/if}
          </div>
        </section>
      {/each}
    </div>
      {@render pluginDock('right')}
    </div>
    {#if mobileApp && note && !attachment && sections.length && !drawer && !distractionFree}
      {#key activePath}
        <button class="floating-outline-button" aria-label={t("Outline")} popovertarget="floating-outline">
          <ListTree size={20} aria-hidden="true" />
        </button>
        <aside id="floating-outline" bind:this={floatingOutline} popover="auto" aria-label={t("Outline")}>
          <Outline {sections} readonly selected={currentHeading} colors={previewColors} updating={note.outlineUpdating}
            onjump={(section, index) => { floatingOutline?.hidePopover(); jumpFromOutline(section, index); }} />
        </aside>
      {/key}
    {/if}
  </main>

  {#if linksPanel || autoDetails}
    <aside id="dock-details" class="note-sidebar dock-panel" data-lode-part="note-sidebar" data-side={layout.panels.details.side} data-drawer={compact ? '' : undefined}
      class:dock-right={layout.panels.details.side === 'right'} class:drawer={compact && linksPanel} class:auto-hide={autoDetails}
      class:editor-edge={editorEdgeDocks.includes('details')}
      class:hide-editor-side-divider={!theme.editorSideDividers && editorEdgeDocks.includes('details')}
      class:revealed={linksPanel || menuRequest?.surface === 'details'} class:edge-bottom={sharedAutoEdge}
      style:--dock-width={`${compact ? 290 : layout.panels.details.width}px`} aria-label={t('Note sidebar')}
      oncontextmenu={(event) => sidebarContextMenu(event, 'details')}>
      {@render dockHandle('details')}
      {#if localGraphOpen}
        <div class="local-graph-header">
          <h2>{t("Local graph")}</h2>
          {#if activePath}
            {@const target = { kind: 'local-graph' as const, path: activePath }}
            {@const saved = bookmarkIds.has(bookmarkId(target))}
            <button class="icon-button small" aria-pressed={saved} aria-label={t('Bookmark local graph')} title={t('Bookmark local graph')}
              disabled={workspaceBusy} onclick={() => toggleBookmark(target)}><BookmarkIcon size={16} /></button>
          {/if}
          <button class="icon-button small" aria-label={t("Close local graph")} title={t("Close local graph")} bind:this={closeGraphButton}
            onclick={closeLocalGraph}><X size={16} /></button>
        </div>
        <div class="sidebar-content backlinks">
          {#if activePath}
            {#await loadLocalGraph()}
              <p class="panel-empty" role="status">{t("Loading local graph…")}</p>
            {:then { default: LocalGraph }}
              {#key JSON.stringify([vaultKey, activePath])}
                <LocalGraph {model} path={activePath} onopen={openGraphNeighbor} />
                {#each activeCommunity as plugin (plugin.sha256)}
                  {#if vaultKey && community.hasPermission(plugin, vaultKey, 'vault:read')}
                    {#each plugin.manifest.graphPanels ?? [] as id (id)}
                      {@const panel = plugin.manifest.panels?.find((panel) => panel.id === id)}
                      {#if panel}
                        {@const session = makeCommunityPanel(plugin, panel, () => localGraphOpen, activePath)}
                         {#if session}<section aria-label={session.title}><h3>{session.title}</h3><CommunityPanel run={session.run} onrender={session.onrender} /></section>{/if}
                      {/if}
                    {/each}
                  {/if}
                {/each}
              {/key}
            {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
          {:else}<p class="panel-empty">{t("Open a note to see its direct links.")}</p>{/if}
        </div>
      {:else if sidebarTabs.length}
        <div class="section-tabs sidebar-tabs" role="tablist" aria-label={t("Note sidebar views")}>
          {#each sidebarTabs as tab (tab)}
            {@const { label, icon: Icon, command } = detailsViews[tab]}
            <button id={`tab-${tab}`} type="button" role="tab" aria-label={label} data-tooltip={toolbarTooltip(label, command)}
              aria-controls={`panel-${tab}`} aria-selected={sidebarTab === tab}
              tabindex={sidebarTab === tab ? 0 : -1} onclick={() => showSidebar(tab)}
              onkeydown={(event) => sidebarKeys(event, sidebarTabs, tab, showSidebar)}><Icon size={17} aria-hidden="true" /></button>
          {/each}
        </div>
        {#each sidebarTabs as tab (tab)}
          <div class="sidebar-content" class:backlinks={tab === 'backlinks' || tab === 'outgoing'}
            id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} hidden={sidebarTab !== tab}>
            {#if sidebarTab === tab}
              {#if tab === 'outline'}
                {#if activePath && !attachment}
                  {#key activePath}
                    <Outline {sections} source={layout.outlineWordCounts ? draftSnapshot : undefined} colors={previewColors} readonly={editLocked || workspaceBusy}
                      updating={note?.outlineUpdating} selected={currentHeading} bookmarked={bookmarkedSections}
                      contextRow={menuRequest?.surface === 'details' ? menuRequest.row : undefined}
                      onjump={jumpFromOutline} onmove={reorderSection} oncontextmenu={outlineContextMenu}
                      onextract={model.vault ? extractSection : undefined}
                      onbookmark={(section) => toggleBookmark(headingBookmark(section))}
                      oncolor={(section) => { colorHeading = section; void showModal('heading-color'); }} />
                  {/key}
                {:else}<p class="panel-empty">{t("Open a note to see its outline.")}</p>{/if}
              {:else if tab === 'relationships'}
                {#if !note || !activePath}
                  <p class="panel-empty">{t("Open a note to see its relationships.")}</p>
                {:else if !relationshipGraph}
                  <p class="panel-empty" role="status">{t("Indexing project…")}</p>
                {:else}
                  <div class="local-graph-header">
                    <button type="button" onclick={() => showRelationshipGraph = !showRelationshipGraph}>
                      {showRelationshipGraph ? t('Show relationship list') : t('Show relationship graph')}
                    </button>
                  </div>
                  {#key JSON.stringify([vaultKey, activePath])}
                    {#if showRelationshipGraph}
                      <RelationshipGraph graph={relationshipGraph} path={activePath} disabled={workspaceBusy}
                        editable={!model.busy && note.outsideVersion === undefined}
                        onopen={(path) => openRelationship(path, focusedPane, true)}
                        onconnect={connectRelationship} oncreate={model.vault ? createRelationshipChild : undefined} />
                    {:else}
                      <NoteRelationships graph={relationshipGraph} path={activePath} sidebar disabled={workspaceBusy}
                        onopen={(path) => openRelationship(path, focusedPane, true)} />
                    {/if}
                  {/key}
                  {#if model.indexMisses}<p class="panel-empty">{t("Some project items could not be indexed.")}</p>{/if}
                {/if}
              {:else if tab === 'lookup'}
                {#if linksPanel}
                  <WordLookup library={dictionaryLibrary} query={lookupQuery} onquery={(query) => lookupQuery = query} />
                {/if}
              {:else if tab === 'calendar'}
                <JournalCalendar month={sidebarJournalMonth} settings={builtInSettings.journal} paths={journalPaths}
                  {activePath} sourceFor={journalSource} disabled={workspaceBusy || journalRunning}
                  onmonthchange={setSidebarJournalMonth} onopen={openSidebarJournalNote} />
              {:else if tab === 'attachments'}
                {#if note && activePath && model.vault}
                  {#await loadNoteAttachments()}
                    <p class="panel-empty" role="status">{t("Loading attachments…")}</p>
                  {:then { default: NoteAttachments }}
                    {#key note}
                      <NoteAttachments path={activePath} source={draft} vault={model.vault} resolver={model.resolver}
                        entries={model.entries} templateFolder={attachmentTemplateFolder} disabled={workspaceBusy}
                        editable={view !== 'read' && !!activeEditor && !workspaceBusy}
                        onopen={(path) => openFileTab(path)} oninsert={insertNoteAttachment} oncreate={createAttachmentFromTemplate} />
                    {/key}
                  {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
                {:else}<p class="panel-empty">{t("Open a note to see its attachments.")}</p>{/if}
              {:else if activePath}
                {#await loadNoteLinks()}
                  <p class="panel-empty" role="status">{t("Loading links…")}</p>
                {:then { default: NoteLinks }}
                  {#key JSON.stringify([vaultKey, activePath])}
                    <NoteLinks {model} disabled={workspaceBusy} path={activePath} mode={tab} onjump={jumpToOccurrence} onnavigate={navigate} onlocalgraph={showLocalGraph}
                      mentionsRequested={mentionSearch?.project === vaultKey && mentionSearch?.path === activePath}
                      onmentionsrequesthandled={() => mentionSearch = undefined}
                      contextRow={menuRequest?.surface === 'details' ? menuRequest.row : undefined} oncontextmenu={noteLinksContextMenu} />
                  {/key}
                {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
              {:else}<p class="panel-empty">{t("Open a note to see its links.")}</p>{/if}
            {/if}
          </div>
        {/each}
      {:else}
        <div class="panel-empty">
          <button id="choose-sidebar-views" class="secondary" aria-haspopup="menu" aria-expanded={menuRequest?.trigger?.id === 'choose-sidebar-views'}
            onclick={(event) => toggleButtonMenu(event.currentTarget, t('Note sidebar views'), [sidebarViewActions()], 'details')}>{t("Choose sidebar views")}</button>
        </div>
      {/if}
    </aside>
  {/if}

  {#if statusBar !== 'off'}
    {@const detailed = statusBar === 'detailed'}
    <footer class="status-bar" class:auto-hide={layout.statusBarAutoHide} class:revealed={menuRequest?.surface === 'status'}
      data-lode-part="status-bar" aria-label={t("Status bar")} oncontextmenu={statusContextMenu}>
      <div class="status-left">
        <span class="status-feedback" role={layout.statusBarAutoHide ? undefined : 'status'} title={feedback || undefined}>{feedback}</span>
        {#if !feedback && (!explorer || layout.explorerTab !== 'files' || vaultStatus !== projectName)}<span title={vaultStatus}>{vaultStatus}</span>{/if}
      </div>
      {#if mcpProject && mcpSharingProject === mcpProject}
        <button type="button" class="plugin-status-button" aria-haspopup="dialog"
          onclick={() => showModal('local-mcp')}>{t("MCP sharing")}</button>
      {/if}
      {#if layout.panelButtons.custom.some((button) => button.location === 'status' && button.visible)}
        <div class="workspace-plugin-actions" role="group" aria-label={t("Status bar custom buttons")}>
          {@render customCommandButtons('status')}
        </div>
      {/if}
      {#if toolbarPlugins.some(({ location }) => location === 'status') || trustedPlugins.widgets.some(({ location }) => location === 'status')}
        <div class="workspace-plugin-actions" role="group" aria-label={t("Plugin status actions")}>
        {#each trustedPlugins.widgets.filter(({ location }) => location === 'status') as widget (widget.key)}
          <TrustedPluginMount mount={widget.mount} path={activeItem} />
        {/each}
        {#each toolbarPlugins.filter(({ location }) => location === 'status') as { plugin, kind, contribution } (`${plugin.manifest.id}:${kind}:${contribution.id}`)}
          <button type="button" class="plugin-status-button" disabled={workspaceBusy || settingsTransferBusy}
            onclick={() => kind === 'panel' ? openCommunityPanel(plugin, contribution)
              : runCommunityCommand(plugin, contribution.id, undefined, true).catch((error) => uiError = message(error))}>{localizePluginLabel(contribution.title, !!plugin.official)}</button>
        {/each}
        </div>
      {/if}
      {#if note}
        {@const cursorLine = view === 'read' ? undefined : activeEditor?.cursorLine()}
        <div class="status-right">
          {#if cursorLine !== undefined}
            <button type="button" class="status-cursor-line" title={t("Go to line")}
              disabled={workspaceBusy} onclick={() => activeEditor?.goToLine()}>{t("Line")} {cursorLine}</button>
          {/if}
          {#if view !== 'read' && (detailed || caretPreferences.overwrite)}
            {@const overwriteShortcut = shortcutLabel(keyboard, 'overwrite')}
            <span class="status-typing" class:status-warning={caretPreferences.overwrite}
              title={overwriteShortcut ? t('Toggle overwrite ({shortcut})', { shortcut: overwriteShortcut }) : t('Typing mode')}>{caretPreferences.overwrite ? t('Overwrite') : t('Insert')}</span>
          {/if}
          {#if statusWords !== undefined}
            <button type="button" class="status-word-count" class:status-selection={selectionSize !== undefined}
              title={selectionSize ? t('Words and characters in the selection. Open project writing statistics.') : t('Words in the Markdown source. Open project writing statistics.')}
              aria-haspopup="dialog" onclick={() => showModal('project-writing-stats')}>
              {countFormat.format(statusWords)} {statusWords === 1 ? 'word' : 'words'}{selectionSize
                ? ` · ${countFormat.format(selectionSize.characters)} ${selectionSize.characters === 1 ? 'char' : 'chars'} selected` : ''}
            </button>
            {#if statusWords > 0 && layout.statusWritingStats.includes('readingTime')}
              <span class="status-reading" title={selectionSize ? t('Estimated selection reading time at {rate} words per minute', { rate: readingWordsPerMinute }) : t('Estimated reading time at {rate} words per minute', { rate: readingWordsPerMinute })}>{statusWords < readingWordsPerMinute ? '<1' : countFormat.format(Math.ceil(statusWords / readingWordsPerMinute))} {t("min read")}</span>
            {/if}
          {/if}
          {#if detailed}
            {#if !selectionSize && metrics?.size}
              {#if layout.statusWritingStats.includes('characters')}
                <span class="status-characters" title={t("Characters in the Markdown source, including spaces and line breaks")}>{countFormat.format(metrics.size.characters)} {metrics.size.characters === 1 ? 'character' : 'characters'}</span>
              {/if}
              {#if layout.statusWritingStats.includes('lines')}
                <span class="status-lines" title={t("Lines in the Markdown source")}>{countFormat.format(metrics.size.lines)} {metrics.size.lines === 1 ? 'line' : 'lines'}</span>
              {/if}
              {#if layout.statusWritingStats.includes('sentences')}
                <span class="status-sentences" title={t("Estimated sentences in the Markdown source")}>{countFormat.format(metrics.size.sentences)} {metrics.size.sentences === 1 ? 'sentence' : 'sentences'}</span>
              {/if}
            {/if}
            {#if note.lastSavedAt !== undefined}
              <time class="status-save-time" datetime={new Date(note.lastSavedAt).toISOString()} title={t('Last saved {time}', { time: fullSaveTime.format(note.lastSavedAt) })}>
                {t("Last saved")} {shortSaveTime.format(note.lastSavedAt)}
              </time>
            {/if}
          {/if}
          <span class="status-save" class:status-warning={note.fileUnavailable || note.exceedsSyncLimit || Boolean(note.saveError) || note.outsideVersion !== undefined}>
            {saveStatus}
          </span>
        </div>
      {/if}
    </footer>
  {/if}
  {#if captureSavedNote || !distractionFree && (statusBar === 'off' || layout.statusBarAutoHide)}
    <div class="status-toast">
      <span role="status">{feedback}</span>
      {#if captureSavedNote && captureSavedNote.vault === model.vault}
        <button class="secondary" onclick={openSavedCapture}>{t('Open note')}</button>
      {/if}
    </div>
  {/if}
</div>

{#if !currentModal && !guidedTourOpen && !menuRequest && !presentation && !distractionFree}
  <ToolbarTooltip />
{/if}

{#if guidedTourOpen}
  <GuidedTour platform={mobileApp ? 'mobile' : desktop ? 'desktop' : 'browser'} capturePath={quickCapturePath}
    paletteShortcut={mobileApp ? undefined : shortcutLabel(keyboard, 'palette')} fromSettings={!!guidedTourReturn}
    onclose={() => closeGuidedTour()} opensync={showSync ? () => closeGuidedTour(true) : undefined} />
{/if}

{#if performanceSettings.hoverPreviews && notePanes && !model.busy && !currentModal && !guidedTourOpen && !menuRequest && !presentation && !distractionFree}
  {#await loadLinkHoverPreview() then { default: LinkHoverPreview }}
    {#key vaultKey}<LinkHoverPreview root={notePanes} {model} />{/key}
  {/await}
{/if}

{#if !currentModal}{@render appContextMenu()}{/if}
{#if wordLookup.installed && lookupAnchor && !currentModal}
  {#key lookupAnchor}
    {#if lookupAnchor.wikipedia}
      <LookupPopover anchor={lookupAnchor} title={t("Wikipedia")} label={t("Wikipedia lookup")} onclose={closeLookup}>
        <WikipediaLookup term={lookupAnchor.wikipedia.term} />
      </LookupPopover>
    {:else}
      <LookupPopover anchor={lookupAnchor} title={lookupQuery.word} label={t("Word lookup")} onclose={closeLookup}>
        {#snippet actions()}
          <button class="icon-button small" type="button" aria-label={t("Open lookup panel")} title={t("Open lookup panel")}
            onclick={() => openLookupPanel().catch((error) => uiError = message(error))}><PanelRight size={16} /></button>
        {/snippet}
        <WordLookup library={dictionaryLibrary} query={lookupQuery} onquery={(query) => lookupQuery = query} showSearch={false} />
      </LookupPopover>
    {/if}
  {/key}
{/if}

{#if printable}
  <div class="print-surface" bind:this={printSurface}>
    {#if printStyle}<svelte:element this={'style'}>{printStyle}</svelte:element>{/if}
    {@html printable.markup}
  </div>
{/if}

{#snippet settingsTransfer(kind: SettingsFileKind)}
  <fieldset class="palette-group settings-transfer" aria-busy={settingsTransferBusy}>
    <legend>{kind === 'theme' ? t('Theme sharing') : t('Settings backup')}</legend>
    <p class="muted setting-description">{kind === 'theme'
      ? t('Use JSON for colors and fonts. Use .lode-theme for CSS and assets.')
      : t('Includes app preferences and project details like paths and bookmarks. Excludes installed CSS themes and snippets.')}</p>
    <div class="recovery-actions">
      <button id={`settings-export-${kind}`} class="secondary" disabled={settingsTransferBusy} onclick={() => transferSettings(kind, 'export')}>{kind === 'theme' ? t('Export palette') : t('Export settings')}</button>
      <button id={`settings-import-${kind}`} class="secondary" disabled={settingsTransferBusy} onclick={() => transferSettings(kind, 'import')}>{kind === 'theme' ? t('Import palette') : t('Import settings')}</button>
    </div>
    {#if settingsTransferStatus}<p class="setting-description" role="status">{settingsTransferStatus}</p>{/if}
  </fieldset>
{/snippet}

<input type="file" hidden multiple bind:this={attachmentPicker} onchange={attachPickedFiles} oncancel={() => attachmentPickerTarget = undefined} />
{#if desktop}
  <LooseFileViewer bind:this={looseFileViewer} {model} {systemPdfViewer} openProject={openFolder} mobile={mobileApp}
    routeProject={openProjectDocument} onopen={finishFilePicker} />
{/if}
{#snippet projectPickerControl()}
  {#if mobileApp}
    <button type="button" class="icon-button" data-tooltip={toolbarTooltip(t('Open file'), 'open-loose-file')} aria-label={t('Open file')}
      aria-haspopup="dialog" disabled={workspaceBusy} onclick={() => looseFileViewer?.pick()}><FileText size={18} /></button>
  {/if}
  <button class="icon-button" data-tooltip={toolbarTooltip(t('Open project'), 'open-folder')} aria-label={t('Open project')} aria-haspopup="dialog" data-tour="open-project" disabled={workspaceBusy}
    onclick={openFolder}><img src={lodeIcon} width="19" height="19" alt="" /></button>
{/snippet}

<dialog data-lode-part="dialog" data-dialog={currentModal} class:command-dialog={currentModal === 'palette'} class:settings-dialog={isSettingsPage(currentModal)}
  class:mobile-capture-dialog={currentModal === 'capture' && mobileApp}
  class:plugin-browser-dialog={currentModal === 'plugins' || currentModal === 'community-plugins'}
   class:attachment-inspector-dialog={currentModal === 'attachment-inspector' || currentModal === 'largest-attachments' || currentModal === 'attachment-gallery' || currentModal === 'format-markdown' || currentModal === 'find-replace' || currentModal === 'project-health'}
  class:visual-workspace-dialog={currentModal === 'vault-properties' || currentModal === 'terminal' || currentModal === 'note-feed'}
  class:sync-dialog={currentModal === 'lode-sync' && desktopWindow}
  class:recent-vault-dialog={currentModal === 'recent-vaults' && mobileApp}
  class:project-picker-dialog={currentModal === 'recent-vaults' && !mobileApp}
   class:recovery-dialog={currentModal === 'recovery' || currentModal === 'compare' || currentModal === 'compare-notes' || currentModal === 'compare-recovery' || currentModal === 'merge-notes' || currentModal === 'repair-vault-links' || currentModal === 'consolidate-attachments' || currentModal === 'sync-note-conflict'} bind:this={dialog}
  use:dismissOnBackdrop onclose={dialogClosed} oncancel={(event) => {
      if (mobileProjectBusy || mobileSyncEditing || resolvingConflict || model.managingFiles || mobileCaptureSaving || exportBusy || settingsTransferBusy || currentModal === 'terminal') event.preventDefault();
    else if (settingsReturn) { event.preventDefault(); void backToSettings(); }
    else if (resumePalette || currentModal === 'palette' || currentModal === 'community-panel' || currentModal === 'plugin-suggestion'
      || isSettingsPage(currentModal)) { event.preventDefault(); closeModal(); }
  }}
  onpaste={convertPaste} ondragover={dragPdfOver} ondrop={dropPdf} aria-labelledby="modal-title">
  {#if isSettingsPage(currentModal)}
    <SettingsWindow page={currentModal} showCommunity={desktopWindow || mobileApp} {showSync}
      disabled={model.managingFiles || exportBusy || settingsTransferBusy || mobileSyncEditing}
      entries={settingsSearchEntries} onresult={openSettingsResult} onpage={showModal} onclose={closeModal}>
      {@render dialogContent()}
    </SettingsWindow>
  {:else}
    {@render dialogContent()}
  {/if}
  {#if currentModal}{@render appContextMenu()}{/if}
</dialog>

{#if pluginModal}
  {@const request = pluginModal}
  <dialog data-lode-part="dialog" data-dialog="trusted-modal" class:visual-workspace-dialog={request.wide} aria-labelledby="trusted-modal-title"
    bind:this={pluginDialog} use:dismissOnBackdrop onclose={(event) => { if (!event.currentTarget.open) request.finish(); }}>
    <header class="modal-heading">
      <h2 id="trusted-modal-title">{request.title}</h2>
      <button class="icon-button" type="button" aria-label={t('Close dialog')} onclick={() => request.finish()}><X size={19} /></button>
    </header>
    {#if isSettingsPage(currentModal)}
      <div class="modal-back">
        <SettingsBackButton onclick={() => request.finish()} />
      </div>
    {/if}
    <div class:modal-form={!request.wide}>
      <TrustedPluginMount mount={request.mount} path="" />
    </div>
  </dialog>
{/if}

{#snippet appContextMenu()}
  {#if menuRequest}
    {#key menuRequest}
      <ContextMenu request={menuRequest} onclose={() => menuRequest = undefined} onchoose={chooseContextAction} />
    {/key}
  {/if}
{/snippet}

  {#snippet pluginSettingsPages(plugin: InstalledPlugin)}
    {#each plugin.manifest.settingsPages ?? [] as id (id)}
      {@const panel = plugin.manifest.panels?.find((panel) => panel.id === id)}
      {#if panel && community.canRun(plugin, vaultKey)}
        {@const session = makeCommunityPanel(plugin, panel, () => true)}
        {#if session}
          <PluginSettingsPage id={id} title={localizePluginLabel(panel.title, !!plugin.official)} run={session.run} />
        {/if}
      {/if}
    {/each}
  {/snippet}

  {#snippet trustedSettingsPages(plugin: InstalledPlugin)}
    {#each trustedPlugins.settingsPages.filter(({ owner }) => owner === plugin.manifest.id) as page (page.id)}
      <fieldset class="palette-group" data-trusted-settings-panel={page.id} tabindex="-1">
        <legend>{localizePluginLabel(page.title, !!plugin.official)}</legend>
        <TrustedPluginMount mount={page.mount} path="" />
      </fieldset>
    {/each}
  {/snippet}

{#snippet dialogContent()}
  {#if currentModal === 'palette'}
    <CommandPalette initialScope={paletteScope} initialQuery={paletteQuery} commands={paletteCommands} headings={paletteHeadings}
      projectHeadings={paletteProjectHeadings} projectIndexing={model.indexing} {linkedNotesStatus} {activePath} symbolsFor={paletteSymbols}
      tagRenames={paletteTagRenames} noteResults={paletteNoteResults} projectEntries={paletteProjectEntries}
      bookmarks={paletteBookmarks} notes={paletteNotes} tagPages={paletteTagPages} hasSearchBookmark={(query) => bookmarkIds.has(bookmarkId({ kind: 'search', query }))}
      ontogglebookmark={(query) => toggleBookmark({ kind: 'search', query })}
      pinned={commandActivity.pinned} recent={commandActivity.recent}
      onpinchange={(pinned) => updateCommandActivity({ ...commandActivity, pinned })}
      cansetshortcut={(entry) => builtInShortcuts.has(entry.id) || additionalShortcuts.some(({ id }) => id === entry.id)}
      onsetshortcut={assignPaletteShortcut}
      {destinationReason} actionsFor={paletteResultActions} bulkActions={paletteBulkActions} previewFor={previewPaletteFile} {feedback}
      fileSearch={{ client: searchClient, documents: () => model.searchCorpus, excludedFolders: treePreferences.hidden,
        indexing: model.indexing || model.searchAttachmentsPending }}
      meaningSearch={{ project: vaultKey, unavailable: paletteMeaningUnavailable,
        openPlugins: desktopWindow ? () => void showModal('plugins') : undefined }}
      projectSearch={desktopWindow ? { windows: windowsDesktop, open: openProjectSearchHit,
        draftFor: (root, path) => model.vault?.root === root ? model.documents.get(path)?.draft : undefined } : undefined}
      {recentEditStatus} onscope={(scope) => shownPaletteScope = scope} onchoose={runPaletteEntry} onclose={closeModal} />
  {:else if currentModal === 'recent-vaults' && !mobileApp}
    <ProjectPicker bind:this={projectPicker} recent={recentVaults} favorites={favoriteVaults} current={model.vault}
      {desktop} busy={model.busy} error={modalError} onopen={switchVault} onfavorite={favoriteProject} onclose={closeModal}
      openProjects={filePickerState.projects} windowLabel={desktopWindow ? getCurrentWindow().label : undefined}
      recentFiles={filePickerState.recent} dropToOpen={windowsDesktop && !detachedToken}
      onfocusproject={desktopWindow ? focusOpenProject : undefined}
      onopenfile={desktopWindow ? (path) => path ? looseFileViewer?.openRecent(path) : looseFileViewer?.pick() : undefined}
      onforgetfile={desktopWindow ? forgetRecentFile : undefined}
      ongitbranches={pickerGitBranches}
      onbranches={desktopWindow ? (remote) => invoke('list_git_clone_branches', { remote }) : undefined}
      onclone={desktopWindow ? cloneGitProject : undefined}
      onreview={desktopWindow ? (source, destination) => invoke('preview_git_import', { source, destination }) : undefined}
      onimport={desktopWindow ? importGitFiles : undefined}
      onrecover={desktopWindow ? recoverGitHistory : undefined}
      onopenclone={desktopWindow ? (root) => switchVault(undefined, undefined, root) : undefined}
      onnewwindow={desktopWindow ? openInNewProjectWindow : undefined}
      onactions={desktopWindow ? openRecentProjectActions : undefined}
      onsample={desktopWindow && (!sampleProjectRoot || !(recentVaults.includes(sampleProjectRoot) || favoriteVaults.includes(sampleProjectRoot))) ? openSampleProject : undefined} />
  {:else}
   {#if !isSettingsPage(currentModal)}
   <header class="modal-heading">
    {#if mobileApp && currentModal === 'capture'}
      <h2 id="modal-title" tabindex="-1">{currentModalTitle}</h2>
    {:else}
      <h2 id="modal-title">{currentModalTitle}</h2>
    {/if}
    <button class="icon-button" aria-label={t("Close dialog")} disabled={mobileProjectBusy || model.managingFiles || mobileCaptureSaving || exportBusy || settingsTransferBusy || resolvingConflict} onclick={closeModal}><X size={19} /></button>
   </header>
   {#if settingsReturn}
     <div class="modal-back">
       <SettingsBackButton disabled={model.managingFiles || exportBusy || settingsTransferBusy} onclick={backToSettings} />
     </div>
   {/if}
   {/if}
  {#if modalError}<p class="modal-error" role="alert">{modalError}</p>{/if}

  {#if currentModal === 'command-buttons'}
    <CommandButtons buttons={layout.panelButtons.custom} commands={[...panelCommands.values()]}
      initialLocation={commandButtonLocation} onsave={saveCommandButton}
      onremove={(id) => updateCommandButtons(layout.panelButtons.custom.filter((button) => button.id !== id))} />
  {:else if currentModal === 'set-note-cover'}
    <ProjectLinkPicker attachments searchLabelOverride={t('Search project images')} initialLabel="" readNote={readPreviewNote}
      files={paletteProjectEntries.attachments.filter(({ id }) => imageType(id))} oninsert={({ path }) => chooseNoteCover(path)} />
  {:else if currentModal === 'insert-project-link' || currentModal === 'insert-attachment'}
    {#key currentModal}
      <ProjectLinkPicker attachments={currentModal === 'insert-attachment'}
        files={currentModal === 'insert-attachment' ? paletteProjectEntries.attachments : model.notes.map(({ path }) => paletteFiles.get(path)!)}
        initialLabel={initialLinkLabel} readNote={readPreviewNote} oninsert={insertPickedLink} />
    {/key}
  {:else if currentModal === 'insert-emoji'}
    <EmojiPicker oninsert={insertPickedEmoji} />
  {:else if currentModal === 'plugin-suggestion' && pluginSuggestion}
    <PluginSuggestionPicker options={pluginSuggestion.options} onchoose={choosePluginSuggestion} />
  {:else if currentModal === 'project-icon' && projectIconTarget}
    {#key projectIconTarget}
      <ProjectIconPicker path={projectIconTarget.path.replace(/^tag:/, '#')} folder={projectIconTarget.folder}
        initial={projectIcons.get(projectIconTarget.path)} onsave={assignProjectIcon} />
    {/key}
  {:else if currentModal === 'name-command' && commandNameDraft}
    <form class="modal-form" onsubmit={submitNamedCommand}>
      <p>{commandNameDraft.source.title}</p>
      <label for="palette-command-name">{t('Command name')}</label>
      <input id="palette-command-name" bind:this={field} bind:value={newTitle} maxlength="120" required autocomplete="off" />
      {#if canSetNoteCreationRule(commandNameDraft.source.id)}
        <label for="note-rule-pattern">{t('Filename pattern')}</label>
        <input id="note-rule-pattern" bind:value={noteRuleDraft.pattern} placeholder={'{{date: YYYY-MM}} Review'} maxlength="512" autocomplete="off" />
        <p class="muted">{t('Use {{date}} or {{time}} for the local date or time, or specify a format such as {{date: YYYY-MM}}. Leave the pattern blank to choose the filename each time.')}</p>
        <label for="note-rule-folder">{t('Destination folder')}</label>
        <input id="note-rule-folder" bind:value={noteRuleDraft.folder} placeholder={t('Project root')} disabled={!noteRuleDraft.pattern.trim()} autocomplete="off" />
        <label for="note-rule-mode">{t('When a note already exists')}</label>
        <select id="note-rule-mode" bind:value={noteRuleDraft.reopen} disabled={!noteRuleDraft.pattern.trim()}>
          <option value={true}>{t('Open existing note')}</option>
          <option value={false}>{t('Create a numbered copy')}</option>
        </select>
      {/if}
      <label><input type="checkbox" bind:checked={pinNamedCommand} /> {t('Pin command')}</label>
      <button class="primary" type="submit">{t('Save named command')}</button>
    </form>
  {:else if currentModal === 'insertion-date-formats'}
    <form class="modal-form" onsubmit={saveDateFormats}>
      <p>{t('Use YYYY, MM, DD, HH, mm, ss, and Z for the local UTC offset. Put literal text in brackets.')}</p>
      <label for="insertion-date-format">{t('Date format')}</label>
      <input id="insertion-date-format" bind:this={field} bind:value={dateFormatDraft.date} placeholder={defaultDateFormats.date} />
      <label for="insertion-time-format">{t('Time format')}</label>
      <input id="insertion-time-format" bind:value={dateFormatDraft.time} placeholder={defaultDateFormats.time} />
      <label for="insertion-timestamp-format">{t('Timestamp format')}</label>
      <input id="insertion-timestamp-format" bind:value={dateFormatDraft.timestamp} placeholder={defaultDateFormats.timestamp} />
      <button class="primary" type="submit">{t('Save formats')}</button>
    </form>
  {:else if currentModal === 'insert-footnote'}
    <form class="modal-form" onsubmit={insertNamedFootnote}>
      <label for="named-footnote-label">{t('Footnote name')}</label>
      <input id="named-footnote-label" bind:this={field} bind:value={footnoteName} required autocomplete="off" />
      <label for="named-footnote-definition">{t('Definition')}</label>
      <textarea id="named-footnote-definition" bind:value={footnoteBody} rows="4" aria-describedby="named-footnote-help"></textarea>
      <p class="muted" id="named-footnote-help">{t('Leave the definition empty to reuse an existing footnote.')}</p>
      <button class="primary" type="submit">{t('Insert footnote')}</button>
    </form>
  {:else if currentModal === 'insert-block-query'}
    <form class="modal-form" onsubmit={insertBlockQuery}>
      <label for="block-query-tag">{t('Tag')}</label>
      <input id="block-query-tag" bind:this={field} bind:value={blockQueryDraft.tag} placeholder={t("#decision")} maxlength="200" autocomplete="off" />
      <label for="block-query-text">{t('Contains text')}</label>
      <input id="block-query-text" bind:value={blockQueryDraft.text} maxlength="250" />
      <label for="block-query-folder">{t('Source folder')}</label>
      <input id="block-query-folder" bind:value={blockQueryDraft.folder} placeholder={t("Meetings")} maxlength="250" autocomplete="off" />
      <button class="primary" type="submit">{t('Insert query')}</button>
    </form>
  {:else if currentModal === 'new-base'}
    <form class="modal-form" onsubmit={submitBase}>
      <label for="base-name">{t("Base name")}</label>
      <input id="base-name" bind:this={field} bind:value={newTitle} maxlength="160" required disabled={model.busy} />
      <p class="muted">{t("Create in")} {parentPath(activeItem) || 'the project root'}.</p>
      <button class="primary" type="submit" disabled={model.busy || !newTitle.trim()}>{t("Create base")}</button>
    </form>
  {:else if currentModal === 'community-panel' && communityPanel}
    {#key communityPanel}<CommunityPanel run={communityPanel.run} onrender={communityPanel.onrender} />{/key}
  {:else if currentModal === 'compare-notes' || currentModal === 'compare-recovery'}
    {#await import('./components/NoteComparison.svelte')}
      <p class="modal-form muted" role="status">{t("Opening note comparison…")}</p>
    {:then { default: NoteComparison }}
      {#key currentModal}<NoteComparison {model} active={activePath} recovery={currentModal === 'compare-recovery'} labels={recoveryLabels} />{/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open note comparison.")}</p>
    {/await}
  {:else if currentModal === 'project-writing-stats'}
    {#await import('./components/ProjectWritingStats.svelte')}
      <p class="modal-form muted" role="status">{t("Opening project writing statistics…")}</p>
    {:then { default: ProjectWritingStats }}
      {#key vaultKey}<ProjectWritingStats {model} />{/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open project writing statistics.")}</p>
    {/await}
   {:else if currentModal === 'sync-note-conflict' && conflictReview}
     <SyncNoteConflict load={conflictReview.load} apply={conflictReview.apply} onresolved={syncConflictResolved}
       onbusy={(busy) => { resolvingConflict = busy; }} />
   {:else if currentModal === 'project-trash' && model.vault}
    {#await import('./components/ProjectTrash.svelte')}
      <p class="modal-form muted" role="status">{t("Opening Lode Trash…")}</p>
    {:then { default: ProjectTrash }}
      {#key model.vault}<ProjectTrash {model} vault={model.vault} />{/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open Lode Trash.")}</p>
    {/await}
  {:else if currentModal === 'find-replace' && findReplaceTarget}
    {@const target = findReplaceTarget}
    {#await import('./components/FindAndReplace.svelte')}
      <p class="modal-form muted" role="status">{t("Opening Find and Replace…")}</p>
    {:then { default: FindAndReplace }}
      {#key target}
        <FindAndReplace {model} note={target.note} initialText={target.text} startAt={target.startAt} onapply={maintenanceApplied}
          onopen={(path, match) => openFindMatch(target, path, match)} onreplace={(source, edits) => replaceInCurrentNote(target, source, edits)} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open Find and Replace.")}</p>
    {/await}
  {:else if currentModal === 'format-markdown' && formatTarget}
    {#if formatTarget.vault === model.vault}
      {#await loadMarkdownFormatting()}
        <p class="modal-form muted" role="status">{t("Opening Markdown formatting…")}</p>
      {:then { default: MarkdownFormatting }}
        <MarkdownFormatting {model} paths={formatTarget.paths} options={markdownFormatOptions} onOptions={setMarkdownFormatOptions} />
      {:catch}
        <p class="modal-error" role="alert">{t("Could not open Markdown formatting.")}</p>
      {/await}
    {:else}
        <p class="modal-error" role="alert">{t("Project changed. Reopen Markdown formatting.")}</p>
    {/if}
  {:else if currentModal === 'terminal' && terminalTarget}
    {#await import('./plugins/terminal/ProjectTerminal.svelte')}
      <p class="modal-form muted" role="status">{t("Opening Project Terminal…")}</p>
    {:then { default: ProjectTerminal }}
      {#key terminalTarget}
        <ProjectTerminal root={terminalTarget.root} folder={terminalTarget.folder} sha256={terminalTarget.sha256}
          settings={terminalTarget.settings} oncancel={closeModal} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open Project Terminal.")}</p>
    {/await}
  {:else if currentModal === 'project-health' && model.vault}
    {#await import('./components/ProjectHealth.svelte')}
      <p class="modal-form muted" role="status">{t("Opening project health check…")}</p>
    {:then { default: ProjectHealth }}
      {#key model.vault}
        <ProjectHealth {model} onopen={openInspectionFile}
          onrepair={(target) => openVaultMaintenance('repair-vault-links', target)}
          onconsolidate={(keep) => openVaultMaintenance('consolidate-attachments', keep)}
          onarchive={(path) => openMoveDialog([path], 'archive-files')} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">{t("Could not open project health check.")}</p>
    {/await}
  {:else if currentModal === 'repair-vault-links' || currentModal === 'consolidate-attachments'}
    {#key currentModal}
      {#await import('./components/VaultMaintenance.svelte')}
        <p class="modal-form muted" role="status">{t("Opening project changes…")}</p>
      {:then { default: VaultMaintenance }}
        <VaultMaintenance {model} mode={currentModal === 'repair-vault-links' ? 'repair' : 'consolidate'} initial={maintenanceSelection} onapply={maintenanceApplied} />
      {:catch}
        <p class="modal-error" role="alert">{t("Could not open project changes.")}</p>
      {/await}
    {/key}
  {:else if currentModal === 'vault-properties'}
    {#key model.vault}
      {#await import('./components/VaultProperties.svelte')}
        <p class="modal-form muted" role="status">{t("Opening properties…")}</p>
      {:then { default: VaultProperties }}
        <VaultProperties {model} onopen={async (path) => { if (await openFileTab(path)) closeModal(); }} />
      {:catch}
        <p class="modal-error" role="alert">{t("Could not open project properties.")}</p>
      {/await}
    {/key}
  {:else if currentModal === 'properties' && note}
    {@const document = note}
    {#key document}
      <NoteProperties source={document.draft} schemas={model.tagSchemas} disabled={model.busy} onchange={(next) => document.change(next)}
        onwikisuggestions={(query, signal) => model.wikiSuggestions(document.active, query, signal, () => sections.map(({ title }) => title), false)}
        onlink={(target) => { closeModal(); void navigate({ target, wiki: true, from: document.active }); }}
        ontag={(tag) => { closeModal(); showTag(tag); }} />
    {/key}
  {:else if currentModal === 'add-yaml' && yamlTarget}
    <AddYamlForm source={yamlTarget.source} disabled={model.busy} apply={insertNoteYaml} />
  {:else if currentModal === 'add-alias' || currentModal === 'add-tag'}
    {@const kind = currentModal === 'add-alias' ? 'alias' : 'tag'}
    <form class="modal-form" onsubmit={(event) => submitNoteMetadata(event, kind)}>
      <label>{kind === 'alias' ? t('Alias') : t('Tag')}<input bind:this={field} bind:value={newTitle} required disabled={model.busy} autocomplete="off" /></label>
      <button class="primary" type="submit" disabled={model.busy || !newTitle.trim()}>{t("Add")} {kind}</button>
    </form>
  {:else if currentModal === 'project-link-alias' && model.vault}
    <form class="modal-form" onsubmit={submitProjectLinkAlias}>
      <label>{t("Project link alias")}<input bind:this={field} bind:value={newTitle} placeholder={model.vault.name} disabled={model.busy} autocomplete="off" /></label>
      <p class="muted">{t("Use this name in links to this project. Clear the field to remove its alias.")}</p>
      <button class="primary" type="submit" disabled={model.busy}>{t("Save alias")}</button>
    </form>
  {:else if currentModal === 'attachment-inspector' && model.vault}
    {#if attachmentScanError}<p class="modal-error" role="alert">{attachmentScanError}</p>{/if}
    {#await import('./components/AttachmentInspector.svelte')}
      <p class="modal-form muted" role="status">{t("Loading attachment inspector…")}</p>
    {:then { default: AttachmentInspector }}
      <AttachmentInspector project={model.vault.name} report={attachmentReport} interval={attachmentCheckMinutes}
        scanning={!!attachmentJob} busy={model.busy} oncheck={checkAttachments} oninterval={changeAttachmentCheckInterval} onopen={openInspectionFile}
        ongallery={model.vault.synced ? undefined : () => openFileInfo('', true, true)}
        onconsolidate={(keep) => openVaultMaintenance('consolidate-attachments', keep)}
        onlargest={model.vault.synced ? undefined : () => openFileInfo('', true)} />
    {:catch}
      <p class="modal-error" role="alert">{t("Could not load the attachment inspector.")}</p>
    {/await}
  {:else if (currentModal === 'file-info' || currentModal === 'largest-attachments' || currentModal === 'attachment-gallery') && fileInfoTarget && model.vault === fileInfoTarget.vault}
    {#await import('./components/FileInfo.svelte')}
      <p class="modal-form muted" role="status">{t('Loading…')}</p>
    {:then { default: FileInfo }}
      {#key fileInfoTarget}
        <FileInfo vault={fileInfoTarget.vault} path={fileInfoTarget.path} folder={fileInfoTarget.folder} gallery={fileInfoTarget.gallery}
          busy={model.busy} onreveal={revealContainingFolder} onopen={openInspectionFile} oninfo={openFileInfo}
          onarchive={(path) => openMoveDialog([path], 'archive-files')} oncopy={(value) => copy(value, false)} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">{t('Could not load file information.')}</p>
    {/await}
  {:else if currentModal === 'rename-tag' || currentModal === 'move-tags'}
    {@const moving = currentModal === 'move-tags'}
    <form class="modal-form" onsubmit={submitTagRename}>
      <label for="tag-new-name">{moving ? t('Destination parent tag') : t('New name for #{tag}', { tag: renameTagFrom })}</label>
      <input id="tag-new-name" bind:value={newTitle} oninput={() => tagMerge = []} disabled={model.busy} required={!moving}
        list={moving ? 'tag-destinations' : undefined} />
      {#if moving}
        <datalist id="tag-destinations">
          {#each paletteTags as { id, title } (id)}<option value={title}></option>{/each}
        </datalist>
        <p class="muted">{t('Leave the parent blank to move the selected tags to the top level. Subtags move with their parent.')}</p>
        {#if !plannedTagMoves}<p role="alert">{t('Enter a valid parent outside the selected tag branches.')}</p>{/if}
      {:else}
        <p class="muted">{t('Updates this tag and its subtags in Markdown, YAML tags, and tag page aliases across the project.')}</p>
      {/if}
      {#if tagMerge.length}
        <p role="alert">{t('These changes will merge into {tags}. To undo a merge, restore the affected notes from File Recovery.', {
          tags: tagMerge.slice(0, 5).map((tag) => `#${tag}`).join(', ') + (tagMerge.length > 5 ? t(' and {count} more', { count: tagMerge.length - 5 }) : ''),
        })}</p>
      {/if}
      <button class="primary" type="submit" disabled={model.busy || (moving ? !plannedTagMoves?.length : !tagName(newTitle) || tagName(newTitle) === renameTagFrom)}>
        {tagMerge.length ? t('Merge tags') : moving ? t('Move tags') : t('Rename tag')}
      </button>
    </form>
  {:else if currentModal === 'export' && exportSource}
    {@const invalidPage = !mobileApp && exportLayout === 'note' && !!printSettingsError(printSettings)}
    <div class="modal-form">
      {#if exportGroup}
        <p>{exportGroup.name} · {exportGroup.sources.length}</p>
        {#if windowsDesktop && exportGroup.sources.length > 1}
          <label for="export-group-mode">{t("PDF output")}</label>
          <select id="export-group-mode" bind:value={exportSeparately} disabled={exportBusy}>
            <option value={false}>{t("Combine into one PDF")}</option>
            <option value={true}>{t("One PDF per note")}</option>
          </select>
        {/if}
        {#if !exportSeparately && exportGroup.sources.length > 1}
          <ExportOrder sources={exportGroup.sources} busy={exportBusy}
            onchange={sources => { if (exportGroup) exportGroup = { ...exportGroup, sources }; }} />
        {/if}
      {:else}
        <label for="export-layout">{t('Print, PDF, and HTML layout')}</label>
        <select id="export-layout" bind:value={exportLayout} disabled={exportBusy}>
          <option value="note">{t("Note")}</option>
          <option value="slides">{t("Slides")}</option>
        </select>
        {#if exportLayout === 'slides'}<p class="muted">{t("To start a new slide, add a blank line, then")} <code>---</code> {t("on its own line.")}</p>{/if}
      {/if}
      {#if !mobileApp}
        <PrintOptions bind:settings={printSettings} sources={exportGroup?.sources ?? [exportSource]} layout={exportLayout}
          title={exportGroup?.name ?? exportSource.title} busy={exportBusy} windows={windowsDesktop} separate={!!exportGroup && exportSeparately} />
      {/if}
      <div class="recovery-actions" aria-busy={exportBusy}>
        {#if mobileApp}
          <button class="primary" disabled={exportBusy} onclick={() => exportDocument('print')}><Printer size={15} /> {t("Print or save as PDF")}</button>
        {:else}
          {#if !exportGroup || !exportSeparately}
            <button class="primary" disabled={exportBusy || invalidPage} onclick={() => exportDocument('print')}><Printer size={15} /> {t("Print")}</button>
          {/if}
          <button class="secondary" disabled={exportBusy || invalidPage} onclick={() => exportDocument('pdf')}>{windowsDesktop ? exportGroup && exportSeparately ? t('Save PDFs to folder…') : t('Save as PDF') : t('Print to PDF')}</button>
        {/if}
        {#if !exportGroup}<button class="secondary" disabled={exportBusy} onclick={() => exportDocument('html')}>{t("Export HTML")}</button>{/if}
      </div>
      {#if !exportGroup}
        {#each trustedPlugins.exportPanels as panel (panel.owner)}
          <TrustedPluginMount mount={panel.mount} path={exportSource.path} />
        {/each}
      {/if}
      {#if exportStatus}<p class="muted" role="status">{exportStatus}</p>{/if}
    </div>
  {:else if currentModal === 'appearance'}
    <ThemeSettings {theme} {styleManager} {activeStyle} {configurableStyles} defaults={themeDefaults} section={appearanceSection} onsection={(section) => appearanceSection = section} onchange={updateTheme}
      lineNumbers={layout.lineNumbers} onlinenumbers={(lineNumbers) => applyLayout({ ...layout, lineNumbers })}
      foldArrows={layout.foldArrows} onfoldarrows={(foldArrows) => applyLayout({ ...layout, foldArrows })}
      onlayout={(name) => { const preset = layoutPresets.find((item) => item.name === name); if (preset) applyPreset(preset); }}>
      {@render settingsTransfer('theme')}
    </ThemeSettings>
  {:else if currentModal === 'layout'}
    <LayoutSettings layout={{ ...layout, view }} onchange={updateLayoutSettings} onpreset={applyPreset} />
  {:else if currentModal === 'recent-vaults' && mobileApp}
    <div class="modal-form mobile-projects" aria-busy={mobileProjectBusy}>
      <p class="muted">{t("Projects are saved on this device. To bring one over from desktop, ZIP its contents and import a copy.")}</p>
      {#if mobileProjects.length}
        <ul class="saved-workspaces" aria-label={t("Projects on this device")}>
          {#each mobileProjects as name (name)}
            {@const active = model.vault?.name === name}
            <li><button class="backlink" disabled={model.busy || mobileProjectBusy || active} onclick={() => manageMobileProject('open', name)}>
              <FolderOpen size={16} /><span><strong>{name}</strong></span>
              {#if active}<CircleCheck size={15} />{:else}<ArrowRight size={15} />{/if}
            </button></li>
          {/each}
        </ul>
      {/if}
      {#if syncBeta}
        <ul class="saved-workspaces" aria-label={t("Synced projects")}>
          {#each mobileSyncedProjects as { id, name } (id)}
            <li><button class="backlink" disabled={model.busy || mobileProjectBusy} onclick={() => openMobileSyncWorkspace({ id, name }).catch((error) => { modalError = message(error); })}>
              <Cloud size={16} /><span><strong>{mobileSyncProjectName(id, name)}</strong></span><ArrowRight size={15} />
            </button></li>
          {/each}
        </ul>
        <button class="secondary" disabled={model.busy || mobileProjectBusy} onclick={() => showModal('lode-sync')}><Cloud size={16} /> {t("Lode Sync")}</button>
      {/if}
      <form class="mobile-project-form" onsubmit={(event) => { event.preventDefault(); void manageMobileProject('create', mobileProjectName); }}>
        <label for="mobile-project-name">{t("New project name")}</label>
        <input id="mobile-project-name" bind:value={mobileProjectName} maxlength="160" disabled={mobileProjectBusy || model.busy} required />
        <div class="recovery-actions">
          <button class="primary" disabled={mobileProjectBusy || model.busy || !mobileProjectName.trim()}>{t("Create project")}</button>
          <button type="button" class="secondary" disabled={mobileProjectBusy || model.busy}
            onclick={openMobileZipPreview}>{t("Import ZIP")}</button>
        </div>
      </form>
      {#if mobileZipPreview}
        <fieldset class="palette-group" disabled={mobileProjectBusy || model.busy}>
          <legend>{t('Archive preview')}</legend>
          <p>{t('Verified entries:')} {mobileZipPreview.length}</p>
          <ul>{#each mobileZipPreview.slice(0, mobileZipShown) as path (path)}<li><bdi>{path}</bdi></li>{/each}</ul>
          {#if mobileZipPreview.length > mobileZipShown}
            <button class="secondary" onclick={() => mobileZipShown += 100}>{t('Show more paths')}</button>
          {/if}
          <form class="mobile-project-form" onsubmit={(event) => { event.preventDefault(); void manageMobileProject('restore_zip', mobileZipName); }}>
            <label>{t('New folder name')} <input bind:value={mobileZipName} maxlength="160" required /></label>
            <div class="recovery-actions">
              <button class="primary" disabled={!mobileZipName.trim()}>{t('Restore to a new folder')}</button>
              <button type="button" class="secondary" onclick={dismissMobileZipPreview}>{t('Close preview')}</button>
            </div>
          </form>
        </fieldset>
      {/if}
      {#if !sampleProjectRoot}
        <button class="secondary" disabled={model.busy || mobileProjectBusy} onclick={openSampleProject}><FolderOpen size={16} /> {t("Open sample project")}</button>
      {/if}
      {#if model.vault instanceof MobileSyncVault}
        <button class="secondary" disabled={mobileProjectBusy || model.busy || exportBusy}
          onclick={() => exportProjectArchive()}>{t("Export notes saved on this device")}</button>
        <p class="muted">{t("Works offline and includes queued edits and saved conflict drafts.")}</p>
        {#key model.vault.project.id}
          {@const projectId = model.vault.project.id}
          <LodeSyncCloudExport mobile {projectId} name={model.vault.name}
            queuedEdits={() => mobileQueuedEdits(projectId)} disabled={mobileProjectBusy || model.busy || exportBusy || !!recordingPhase}
            onbusy={(busy) => {
              exportBusy = busy;
              if (busy) {
                modalError = mobileProjectStatus = '';
                mobileDeviceExport = undefined;
              }
            }} />
        {/key}
      {:else if model.vault}
        <button class="secondary" disabled={mobileProjectBusy || model.busy || exportBusy}
          onclick={() => exportProjectArchive()}>{t("Export current project as ZIP")}</button>
      {/if}
      {#if mobileProjectBusy || exportBusy || mobileProjectStatus}<p class="muted" role="status">{mobileProjectBusy || exportBusy ? t('Working…') : mobileProjectStatus}</p>{/if}
      {#if mobileDeviceExport}
        {#each mobileDeviceExport.attachmentWarnings as warning}
          <p class="muted">{warning}</p>
        {/each}
        {#if mobileDeviceExport.unavailableAttachments.length}
          <p class="muted">{t("Attachments not included in the device ZIP:")}</p>
          <ul aria-label={t("Unavailable attachments")}>
            {#each mobileDeviceExport.unavailableAttachments as path (path)}<li>{path}</li>{/each}
          </ul>
        {/if}
      {/if}
    </div>
  {:else if currentModal === 'workspaces'}
    <div class="workspace-list">
      <h3 id="saved-workspaces-label">{t("Saved workspaces")}</h3>
      {#if vaultWorkspaces.length}
        <ul class="saved-workspaces" aria-labelledby="saved-workspaces-label">
          {#each vaultWorkspaces as workspace (workspace)}
            {@const count = Math.min(openTabLimit, workspace.panes.reduce((total, item) => total + item.tabs.length, 0))}
            {@const panels = workspace.layout?.panels}
            {@const sidebars = panels?.explorer.visible
              ? (panels.details.visible ? t('Both sidebars') : t('Project sidebar'))
              : (panels?.details.visible ? t('Note sidebar') : t('Sidebars hidden'))}
            <li class="saved-workspace-row">
              <button class="backlink" disabled={model.busy} onclick={() => loadWorkspace(workspace)} oncontextmenu={(event) => workspaceContextMenu(event, workspace)}>
                <Layers size={16} /><span><strong>{workspace.name}</strong><small>{count === 1 ? t('1 tab') : t('{count} tabs', { count })}{#if workspace.panes.length > 1} · {t('{count} panes', { count: workspace.panes.length })}{/if}{panels ? ' · ' + sidebars : ''}</small></span><ArrowRight size={15} />
              </button>
              <button class="icon-button workspace-delete" type="button" disabled={model.busy} title={t("Delete workspace")}
                aria-label={t('Delete workspace {name}', { name: workspace.name })} onclick={() => requestWorkspaceDeletion(workspace)}><Trash2 size={17} /></button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">{t("No saved workspaces in this project.")}</p>
      {/if}
    </div>
    <form class="modal-form" onsubmit={saveWorkspace}>
      <h3>{t("Save current layout")}</h3>
      <p class="muted">{t("Includes open tabs, note views, and sidebars.")}</p>
      <label for="workspace-name">{t("Workspace name")}</label>
      <input id="workspace-name" bind:this={field} bind:value={workspaceName} maxlength="80" required autocomplete="off" disabled={model.busy} />
      <button class="primary" type="submit" disabled={model.busy || !workspaceName.trim()}><Save size={16} />{existingWorkspace ? t('Update workspace') : t('Save workspace')}</button>
    </form>
    <dialog class="workspace-delete-dialog" data-lode-part="dialog" data-dialog="delete-workspace" bind:this={workspaceDeleteDialog}
      use:dismissOnBackdrop aria-labelledby="workspace-delete-title" aria-describedby="workspace-delete-description"
      onclose={(event) => { if (!event.currentTarget.open) workspaceToDelete = undefined; }}>
      <header class="modal-heading"><h2 id="workspace-delete-title">{t("Delete workspace")}</h2></header>
      <div class="modal-form">
        <p id="workspace-delete-description">{t("Delete the saved workspace “")}{workspaceToDelete?.name}”?</p>
        <div class="recovery-actions">
          <button class="secondary" bind:this={cancelWorkspaceDelete} onclick={() => workspaceDeleteDialog?.close()}>{t("Cancel")}</button>
          <button class="primary" disabled={model.busy} onclick={deleteWorkspace}><Trash2 size={16} />{t("Delete")}</button>
        </div>
      </div>
    </dialog>
  {:else if currentModal === 'keyboard'}
    <KeyboardSettingsPanel settings={keyboard} additional={additionalShortcuts} contextual={contextualPluginShortcuts}
      commandTitles={new Map(paletteCommands.map(({ id, title }) => [id, title]))} onchange={updateKeyboard} />
  {:else if currentModal === 'editor-settings'}
    <div class="layout-settings">
       <EditorSettings {showPasteOptions} {previewTablePastes} {namePastedImages} {autoCloseMarkdown} {orderedLists} {newFootnotePlacement} {showFootnotePrompt} {markdownLint} {imageAlignment}
         onpreviewtablepastes={(checked) => {
           previewTablePastes = checked;
           saveEnabledPreference(previewTablePastesKey, checked);
         }}
        {rememberFoldedSections}
        onrememberfoldedsections={(checked) => {
          rememberFoldedSections = checked;
          saveEnabledPreference(rememberFoldedSectionsKey, checked);
        }}
        onnamepastedimages={(checked) => {
          namePastedImages = checked;
          saveEnabledPreference(namePastedImagesKey, checked);
        }}
        onimagealignment={(alignment) => {
          imageAlignment = alignment;
          if (!saveActiveProjectSettings('imageAlignment')) {
            try { localStorage.setItem(imageAlignmentKey, alignment); } catch { /* Storage unavailable */ }
          }
        }}
        onpasteoptions={setShowPasteOptions} onmarkdownlint={toggleMarkdownLint} ondateformats={openDateFormats}
        onautoclosemarkdown={(checked) => {
          autoCloseMarkdown = checked;
          if (!saveActiveProjectSettings('autoCloseMarkdown')) saveEnabledPreference(autoCloseMarkdownKey, checked);
        }}
        onorderedlists={(settings) => {
          orderedLists = settings;
          if (!saveActiveProjectSettings('orderedLists')) saveOrderedListSettings(settings);
        }}
        onfootnoteplacement={(placement) => {
          newFootnotePlacement = placement;
          if (!saveActiveProjectSettings('newFootnotePlacement')) {
            try { localStorage.setItem(newFootnotePlacementKey, placement); } catch { /* Storage unavailable */ }
          }
        }}
        onfootnoteprompt={(checked) => {
          showFootnotePrompt = checked;
          if (!saveActiveProjectSettings('showFootnotePrompt')) saveEnabledPreference(footnotePromptKey, checked);
        }} />
      <EditorCaretSettings settings={caretPreferences} onchange={updateCaret} />
    </div>
  {:else if currentModal === 'settings'}
    {@const systemOption = systemLanguageOption()}
    <div class="layout-settings">
      <div class="settings-row settings-group-row">
        <label for="interface-language">
          {t('Interface language')}
          {#if language.current !== 'en'}<small class="muted" lang="en" dir="ltr">Language</small>{/if}
        </label>
        <select id="interface-language" value={language.preference} onchange={(event) => setInterfaceLanguage(event.currentTarget.value)}>
          <option value="system" lang={systemOption.code} dir={systemOption.direction}>{systemOption.label}</option>
          {#each interfaceLanguages as { code, name, direction } (code)}
            <option value={code} lang={code} dir={direction}>{name}</option>
          {/each}
        </select>
      </div>
      {#if desktopWindow}
        <div class="settings-row">
          <label for="default-pdf-viewer">{t('PDF viewer')}</label>
          <select id="default-pdf-viewer" value={systemPdfViewer ? 'system' : 'lode'} onchange={(event) => {
            systemPdfViewer = event.currentTarget.value === 'system';
            saveEnabledPreference(systemPdfViewerKey, systemPdfViewer);
          }}>
            <option value="lode">{t('Lode')}</option>
            <option value="system">{t('System default')}</option>
          </select>
        </div>
      {/if}
      <NetworkSettings />
      {#if desktopWindow}
        <AppUpdateSettings offline={networkSettings.offline} checkingAppUpdates={!!appUpdateCheck}
          checkingAppUpdatesManually={appUpdateCheck === 'manual'} {downloadingAppUpdate}
          {appUpdateError} {appUpdateResult} appUpdaterAvailable={appUpdaterAvailable ?? false} {autoInstallAppUpdates} {autoCheckAppUpdates}
          oncheck={() => checkForAppUpdates()} oninstall={() => downloadAppUpdate(true)} onrelease={openAppRelease}
          onmode={(mode) => {
            if (appUpdaterAvailable) {
              autoInstallAppUpdates = mode === 'install';
              saveEnabledPreference(autoInstallAppUpdatesKey, autoInstallAppUpdates);
            }
            autoCheckAppUpdates = mode !== 'off';
            saveEnabledPreference(autoCheckAppUpdatesKey, autoCheckAppUpdates);
            if (mode === 'install') void checkForAppUpdates('enable-auto-install');
            else checkDailyAppUpdate();
          }} />
        <DesktopTraySettings {closeToTray} {minimizeToTray}
          onclosechange={(checked) => {
            closeToTray = checked;
            saveEnabledPreference(closeToTrayStorageKey, closeToTray);
          }}
          onminimizechange={(checked) => {
            minimizeToTray = checked;
            saveEnabledPreference(minimizeToTrayStorageKey, minimizeToTray);
          }} />
      {/if}
      <PerformanceSettingsPanel settings={performanceSettings} {windowsDesktop} {graphics} {graphicsPending} {graphicsError}
        onchange={updatePerformance} ongraphics={updateGraphics} />
      <MenuSettings mode={contextMenuMode} onchange={(mode) => {
        contextMenuMode = mode;
        saveContextMenuMode(mode);
      }} />
      <div class="settings-row">
         <div><strong>{t('Guided tour')}</strong><p class="muted setting-description">{t('Open a project, write in Markdown, and get to know the workspace.')} <DocsLink path="/start/quick-start/">{t('Quick start guide')}</DocsLink></p></div>
         <button id="start-settings-tour" class="secondary" disabled={model.managingFiles || settingsTransferBusy}
           onclick={(event) => openGuidedTour(event.currentTarget)}>{t('Start tour')}</button>
      </div>
      {#if desktopWindow}
        <div class="settings-row">
          <div>
            <strong>{t('Lode Web Clipper')}</strong>
            <p class="muted setting-description">{t('Save articles, selections, links, and highlights from your browser as project notes.')}</p>
          </div>
          <DocsLink path={webClipperGuide}>{t('Install and use Lode Web Clipper')}</DocsLink>
        </div>
      {/if}
    </div>
  {:else if currentModal === 'project-files'}
    <div class="layout-settings">
      {#if desktop && model.vault}
        <div class="settings-row">
          <div>
            <strong>{t('Project settings')}</strong>
            <p class="muted setting-description">
              {projectSettings
                ? t('Appearance, editor preferences, shortcuts, and file preferences are saved in .lode in this project.')
                : t('Save appearance, editor preferences, shortcuts, and file preferences in this project. Update Lode on all devices before syncing project settings.')}
            </p>
            {#if projectSettingsError}<p class="modal-error" role="alert">{projectSettingsError}</p>{/if}
          </div>
          {#if library?.defaults && !projectSettings}
            <button class="secondary" onclick={() => {
              if (!library?.data.settings) return;
              localStorage.removeItem('lode.library-overrides.v1:' + vaultKey);
              const defaults = decodeProjectSettings(library.data.settings);
              library = { ...library, defaults };
              useDeviceSettings(false);
            }}>{t('Restore shared library settings')}</button>
          {/if}
          {#if projectSettings}
            <label>
              <input type="checkbox" checked={useProfileSettings} disabled={projectSettingsWriting}
                onchange={(event) => useDeviceSettings(event.currentTarget.checked)} />
              {t('Use profile settings on this device')}
            </label>
          {:else if model.vault.synced}
            <p class="muted">{t('Create project settings on a linked desktop to use them on this device.')}</p>
          {:else}
            <button class="secondary" disabled={!projectSettingsReady || projectSettingsWriting}
              onclick={() => {
                useProfileSettings = false;
                saveEnabledPreference(`lode.project-profile-settings.v1:${vaultKey}`, false);
                queueProjectSettings(projectSettingsSnapshot());
              }}>{t('Save settings in project')}</button>
          {/if}
        </div>
      {/if}
      <NewNoteSettings settings={model.newNoteFrontmatter} onchange={(settings) => {
        model.updateNewNoteFrontmatter(settings, !activeProjectSettings);
        saveActiveProjectSettings('newNoteFrontmatter');
      }} />
      <LinkSettings settings={model.linkSettings} onchange={(settings) => {
        model.updateLinkSettings(settings, !activeProjectSettings);
        saveActiveProjectSettings('links');
      }} />
       <FileTreeSettings {projectName} settings={treePreferences} onchange={setTreePreferences}
         gitSyncStatus={desktopWindow ? showGitSyncStatus : undefined}
         onGitSyncStatus={(enabled) => {
           showGitSyncStatus = enabled;
           saveEnabledPreference(gitSyncStatusKey, enabled);
         }} />
       {#if model.vault}
         {#if !model.vault.synced}
           <p>{t('Add a lode.ignore file at the project root to exclude files and folders from Files and project search.')}</p>
         {/if}
         <AttachmentLocationSettings projectName={model.vault.name} location={treePreferences.attachments}
          {defaultSharedFolder} {attachmentFolders} {activePath} busy={model.busy}
          onchange={setAttachmentLocation} oninspect={(trigger) => showModal('attachment-inspector', trigger)} />
      {/if}
    </div>
   {:else if currentModal === 'plugins'}
    {#snippet bundledDetails(id: string)}
      {#if id === 'dictionary'}
        {@const action = wordLookup.installed ? t('Disable') : t('Enable')}
        <div><button type="button" class="secondary" aria-label={wordLookup.installed ? t('Disable Dictionary & Thesaurus') : t('Enable Dictionary & Thesaurus')} onclick={toggleWordLookup}>{action}</button></div>
        {#if modalError}<p class="modal-error" role="alert">{modalError}</p>{/if}
        <WordLookupSettings library={dictionaryLibrary} settings={wordLookup}
          onchange={updateWordLookupSettings} openExternal={openDictionarySource} />
      {:else}
        {@const plugin = appPlugins.find((item) => item.id === id)}
        {#if plugin}
          {#if 'requiresProject' in plugin && !vaultKey}
            <p>{t("Open a local project to edit these settings.")}</p>
          {:else}
            {#key vaultKey}
              <BuiltInPluginSettings kind={plugin.id} project={vaultKey} onsave={() => builtInSettingsRevision++} />
            {/key}
          {/if}
        {/if}
      {/if}
    {/snippet}
    <CommunityPluginsPanel bind:this={officialSettingsBrowser} manager={community} project={vaultKey} projectName={model.vault?.name} official showDownloads={desktopWindow || mobileApp}
      bundledPlugins={bundledPluginList} {bundledDetails} settingsPages={pluginSettingsPages} {trustedSettingsPages}
      onopenmcp={desktopWindow ? () => void showModal('local-mcp') : undefined}
      hasTrustedSettings={(id) => trustedPlugins.settingsPages.some(({ owner }) => owner === id)} />
   {:else if currentModal === 'community-plugins' && (desktopWindow || mobileApp)}
    <CommunityPluginsPanel bind:this={communitySettingsBrowser} manager={community} project={vaultKey} projectName={model.vault?.name} settingsPages={pluginSettingsPages}
      {trustedSettingsPages} hasTrustedSettings={(id) => trustedPlugins.settingsPages.some(({ owner }) => owner === id)} />
  {:else if currentModal === 'advanced'}
    {#if desktopWindow}
      <ProjectBackupSettings root={model.vault?.root} synced={model.vault?.synced}
        flush={async (root) => {
          const vault = model.vault;
          if (vault?.root !== root) return true;
          return !recordingPhase && !model.busy && await model.flush() && model.vault === vault;
        }}
        openRestored={async (path) => {
          await switchVault(undefined, undefined, path);
          if (model.vault?.root !== path) throw new Error(model.error || t('Could not open the restored folder.'));
          closeModal();
        }}
        openSync={() => void showModal('lode-sync')} />
    {:else if mobileApp}
      <fieldset class="palette-group">
        <legend>{t('Project ZIP backups')}</legend>
        <p class="muted setting-description">{t('On this device, export a project ZIP or import one into a new project from Projects. For scheduled ZIP backups, use Lode on a computer.')}</p>
        <div class="layout-controls">
          {#if model.vault}<button class="primary" disabled={exportBusy} onclick={() => exportProjectArchive()}>{t('Export project ZIP')}</button>{/if}
          <button class="secondary" onclick={() => showModal('recent-vaults')}>{t('Open Projects to import ZIP')}</button>
        </div>
      </fieldset>
    {/if}
    <BackupSettings settings={model.backupSettings} onchange={(settings) => model.updateBackupSettings(settings)}>
      {@render settingsTransfer('settings')}
    </BackupSettings>
  {:else if currentModal === 'about'}
    <AboutSettings />
  {:else if currentModal === 'local-mcp' && desktopWindow}
    {#if mcpProject && mcpPlugin}
      {#key mcpProject.root + ':' + mcpPlugin.sha256}
        <div use:mountLodeMcp={mcpView(mcpProject, mcpPlugin)}></div>
      {/key}
    {:else}
      <p class="muted">{t("Open a local project and enable Lode AI with trusted app access to share its notes.")}</p>
    {/if}
  {:else if currentModal === 'lode-sync'}
    {#if syncBeta && mobileApp}
      <LodeSyncSettings mobile {writingDefaults} deviceNoteView={layout.view} {deviceMarkdownLint}
        editing={mobileSyncEditing || mobileSyncWorking} onreviewsignout={async () => {
        if (model.vault?.synced && !await model.flush()) throw t('Save or resolve your open note changes before signing out.');
      }} onbeforesignout={async () => {
        if (!model.vault?.synced) return;
        await openSampleProject();
        if (model.vault?.synced) throw new Error(t('Save your changes and switch projects before signing out.'));
      }}>
        <MobileSyncProjects initialProject={model.vault instanceof MobileSyncVault ? model.vault.project.id : undefined} initialHistoryPath={syncHistoryPath} initialHistoryItem={model.entries.find(({ path }) => path === syncHistoryPath)?.syncItem} generation={mobileSyncGeneration} recovered={mobileSyncRecovered} issue={mobileSyncIssue} progress={mobileSyncProgress}
          {listPattern} {loadEditor} caret={caretPreferences} typography={theme.typography} {keyboard} oncopy={copy} onsync={() => wakeMobileSync()}
           {showPasteOptions} {previewTablePastes} {namePastedImages} onpasteoptionschange={setShowPasteOptions}
          onopen={openMobileSyncWorkspace} onopenlocal={async (root) => {
            await switchVault(undefined, undefined, root);
            if (model.vault?.root !== root) throw model.error || t('Could not open the recovered project. Find it in the Projects picker.');
            closeModal();
          }} onediting={(editing) => { mobileSyncEditing = editing; }} onbusy={(busy) => { mobileSyncWorking = busy; }} onofflinechange={(project) => {
            if (model.vault?.root === MobileSyncVault.rootFor(project)) void model.refreshTree();
           }} onverified={(project) => {
             mobileSyncGeneration += 1;
             if (model.vault?.root === MobileSyncVault.rootFor(project)) void refresh();
           }} onnoteresolved={(project) => {
             if (model.vault?.root === MobileSyncVault.rootFor(project)) void refresh();
           }} />
      </LodeSyncSettings>
    {:else if syncBeta}
      <LodeSyncSettings {writingDefaults} deviceNoteView={layout.view} {deviceMarkdownLint}
        vault={model.vault} issue={syncIssue} round={desktopSyncRound} historyPath={syncHistoryPath} inspectProject onsync={() => wakeDesktopSync()}
        onaccess={(access) => { desktopSyncAccess = access; }}
        onrename={(path, kind) => { void openRenameDialog(kind === 'folder' ? 'rename-folder' : kind === 'note' ? 'rename' : 'rename-attachment', path); }}
        onopen={async (root) => {
        await switchVault(undefined, undefined, root);
        if (model.vault?.root !== root) throw model.error || t('Could not open the synced project. Try opening the folder again.');
        closeModal();
      }} />
    {:else if desktop && syncBeta === undefined}
      <div class="modal-form"><p role="status">{t("Checking Sync availability…")}</p></div>
    {:else}
      <div class="modal-form"><p class="muted">{t("Sign-in is available in Windows, macOS, Linux, Android, and iPhone builds configured for the Lode Sync service.")}</p></div>
    {/if}
  {:else if currentModal === 'heading-color' && colorHeading}
    <div class="modal-form">
      <label class="palette-color">
        <input type="color" aria-label={t("Heading color")} value={noteColors?.[colorHeading.id] ?? colorValue(activeStyle ? theme : { ...theme, styles: {} }, headingColorKey(colorHeading.level), theme.mode, themeDefaults)}
          oninput={(event) => updateHeadingColor(event.currentTarget.value)} />
        <span>{colorHeading.title}<small>{t("H")}{colorHeading.level} · {theme.mode} {t("mode")}</small></span>
      </label>
      <button class="secondary" disabled={!noteColors?.[colorHeading.id]} onclick={() => updateHeadingColor()}>{t("Use heading level color")}</button>
    </div>
  {:else if currentModal === 'compare'}
    {#if note?.outsideVersion === null}
      {#if note.recoveryError}<p class="modal-error" role="alert">{note.recoveryError}</p>{/if}
      <div class="modal-form">
        <p>{t("This note was moved or deleted outside Lode.")}</p>
        <div class="recovery-actions">
          <button class="primary" disabled={model.busy} onclick={() => note && resolveMissingNote('copy', note)}>{t("Save as copy")}</button>
          <button class="secondary" disabled={model.busy} onclick={() => note && resolveMissingNote('discard', note)}>{t("Discard")}</button>
        </div>
      </div>
    {:else if note?.outsideVersion !== undefined}
      {#if note.recoveryError}<p class="modal-error" role="alert">{note.recoveryError}</p>{/if}
      <div class="modal-form">
        <div class="recovery-compare">
          <label>{t("Your edits")}<textarea rows="14" readonly value={draft}></textarea></label>
          <label>{t("Other version")}<textarea rows="14" readonly value={note?.outsideVersion}></textarea></label>
        </div>
        <div class="recovery-actions">
          <button class="primary" disabled={model.busy} onclick={() => resolveConflict('mine')}>{t("Keep my edits")}</button>
          <button class="secondary" disabled={model.busy} onclick={() => resolveConflict('outside')}>{t("Use the other version")}</button>
        </div>
      </div>
     {:else}<p class="modal-form muted">{t("No conflicting version.")}</p>{/if}
  {:else if currentModal === 'recovery'}
    <div class="modal-form">
      {#if recoveryPath}
        <p class="muted">{t("Versions for")} {recoveryPath}</p>
        <button class="secondary" disabled={loadingRecovery || model.busy} onclick={() => openRecovery()}>{t("Show all project versions")}</button>
      {/if}
      {#if loadingRecovery}
        <p class="muted">{t("Opening File Recovery…")}</p>
      {:else if recoveryItems.length}
        <label>{t("Saved version")}<select bind:value={selectedRecovery}>
          {#each recoveryItems as item (item.id)}
            <option value={item}>{item.path} · {recoveryLabels[item.kind]} · {new Date(item.time).toLocaleString()}</option>
          {/each}
        </select></label>
        {#if selectedRecovery}
          {@const item = selectedRecovery}
          <textarea aria-label={t("Saved version preview")} rows="14" readonly value={item.text}></textarea>
          <RecoveryPreview source={item.text} />
          <div class="recovery-actions">
            <button class="primary" disabled={model.busy} onclick={() => recover(item, false)}>{t("Recover as copy")}</button>
            {#if model.notes.some(({ path }) => path === item.path)}
              <button class="secondary" disabled={model.busy || model.documents.get(item.path)?.outsideVersion !== undefined} onclick={() => recover(item, true)}>{t("Restore version")}</button>
            {/if}
          </div>
        {/if}
      {:else if !modalError}
        <p class="muted">{recoveryPath ? t('No recovery copies for this note.') : t('No recovery copies for this project.')}</p>
      {/if}
    </div>
  {:else if currentModal === 'extract-note' && extraction}
    <form class="modal-form" onsubmit={createExtractedNote}>
      <label for="extract-name">{t("New note name")}</label>
      <input id="extract-name" bind:this={field} bind:value={newTitle} required disabled={model.busy} autocomplete="off" />
      <label for="extract-folder">{t("Destination folder")}</label>
      <select id="extract-folder" bind:value={extractionFolder} disabled={model.busy}>
        <option value="">{t("Project root")}</option>
        {#each model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path).sort((a, b) => a.localeCompare(b)) as path (path)}
          <option value={path}>{path}</option>
        {/each}
      </select>
      <p class="muted">{t("Leaves a link in")} {noteTitle(extraction.path)}.</p>
      <button class="primary" type="submit" disabled={model.busy}>{t("Extract to new note")}</button>
    </form>
  {:else if currentModal === 'transfer-note-selection' && selectionTransfer}
    <form class="modal-form" onsubmit={submitSelectionTransfer}>
      <p class="muted">{t("Destination:")} {selectionTransfer.destination}</p>
      {#if selectionTransfer.mode === 'move'}
        <label class="check-label">
          <input type="checkbox" bind:checked={selectionLeaveLink} disabled={model.busy} data-selection-transfer-focus />
          {t("Leave a link in the source note")}
        </label>
      {:else if !selectionTransfer.placement}
        <label>{t("Placement")}<select bind:value={selectionPlacement} disabled={model.busy} data-selection-transfer-focus>
          <option value="append">{t("Append to destination")}</option>
          <option value="prepend">{t("Prepend to destination")}</option>
        </select></label>
      {/if}
      <button class="primary" type="submit" disabled={model.busy} data-selection-transfer-focus>{selectionTransfer.mode === 'move' ? t('Move selection')
        : selectionTransfer.placement === 'append' ? t('Append selection') : selectionTransfer.placement === 'prepend' ? t('Prepend selection') : t('Copy selection')}</button>
    </form>
  {:else if currentModal === 'merge-notes'}
    <form class="modal-form" onsubmit={submitMerge}>
      <p class="muted">{t("Merge")} {mergeSource} {t("into an existing note.")}</p>
      <label>{t("Destination note")}<select value={mergeDestination} disabled={model.busy} required onchange={(event) => {
        mergeDestination = event.currentTarget.value;
        void loadMergePreview();
      }}>
        <option value="">{t("Choose a note")}</option>
        {#each model.notes.map(({ path }) => path).filter((path) => path !== mergeSource).sort((a, b) => a.localeCompare(b)) as path (path)}
          <option value={path}>{path}</option>
        {/each}
      </select></label>
      <label>{t("Placement")}<select value={mergePlacement} disabled={model.busy} onchange={(event) => {
        mergePlacement = event.currentTarget.value === 'prepend' ? 'prepend' : 'append';
        void loadMergePreview();
      }}>
        <option value="append">{t("Append to destination")}</option>
        <option value="prepend">{t("Prepend to destination")}</option>
      </select></label>
      {#if mergeLoading}<p class="muted" role="status">{t("Loading preview…")}</p>{/if}
      {#if mergePreview}
        <VaultChangeReview change={mergePreview} />
      {:else if mergeDestination && !mergeLoading}
        <button type="button" class="secondary" disabled={model.busy} onclick={loadMergePreview}>{t("Refresh preview")}</button>
      {/if}
      <button class="primary" type="submit" disabled={!mergePreview || model.busy || mergeLoading}>{t("Merge notes")}</button>
    </form>
  {:else if currentModal === 'new-folder' || currentModal === 'duplicate'}
    <form class="modal-form" onsubmit={createVaultItem}>
      <label for="vault-item-name">{currentModal === 'new-folder' ? t('Folder name') : t('File name')}</label>
      <input id="vault-item-name" bind:this={field} bind:value={newTitle} required disabled={model.busy} autocomplete="off" />
      <p class="muted">{t("Create in")} {(currentModal === 'new-folder' ? managedPath : parentPath(managedPath)) || 'the project root'}.</p>
      <button class="primary" type="submit" disabled={model.busy}>{currentModal === 'new-folder' ? t('Create folder') : t('Duplicate note')}</button>
    </form>
  {:else if currentModal === 'rename' || currentModal === 'rename-folder' || currentModal === 'rename-attachment' || currentModal === 'move' || currentModal === 'rename-pattern' || currentModal === 'archive-files'}
    {@const batch = currentModal === 'move' || currentModal === 'rename-pattern' || currentModal === 'archive-files'}
    <form class="modal-form" onsubmit={changeVaultPaths}>
      {#if !batch}
        <label for="rename-title">{currentModal === 'rename-folder' ? t('Folder name') : t('File name')}</label>
        <input id="rename-title" bind:this={field} bind:value={newTitle} disabled={model.busy} required autocomplete="off" />
      {:else if currentModal === 'move'}
        <p class="muted">{movePaths.length === 1 ? fileName(movePaths[0]) : t('{count} items selected', { count: movePaths.length })}</p>
        <label for="move-folder">{t("Destination folder")}</label>
        <select id="move-folder" bind:value={moveFolder} disabled={model.busy}>
          <option value="">{t("Project root")}</option>
          {#each moveDestinations as path (path)}
            <option value={path}>{path}</option>
          {/each}
        </select>
        {#if moveOwner}
          <label><input type="checkbox" bind:checked={moveAttachments} disabled={model.busy} />
            {t('Move attachments used only by this note and update links')}</label>
          {#if moveAttachments && !modalError && !exclusiveFiles?.size}
            <p class="muted" role="status">{exclusiveFiles ? t('No attachments found.') : t('Checking attachments…')}</p>
          {/if}
        {/if}
      {:else if currentModal === 'rename-pattern'}
        <label for="rename-pattern">{t("Filename pattern")}</label>
        <input id="rename-pattern" bind:this={field} bind:value={renamePattern} placeholder={'{n} - {name}'}
          aria-describedby="rename-pattern-help" disabled={model.busy} required autocomplete="off" />
        <p id="rename-pattern-help" class="muted">{t('Use {name} for the original name and {n} for its number in path order. Lode keeps the extension.')}</p>
      {:else}
        <p class="muted">{t("Move these files into the project’s Archive folder.")}{movePreview?.createArchive ? ' Lode will create the folder.' : ''}</p>
      {/if}
      {#if batch && movePreview}
        {#if movePreview.requested.size}
          <ul class="relocation-preview" aria-label={t("Destination paths")}>
            {#each movePreview.requested as [from, to] (from)}
              <li><span>{from}</span> → <strong>{to}</strong>{from === to ? ' (already there)' : ''}</li>
            {/each}
          </ul>
        {/if}
        {#if movePreview.error}<p class="modal-error" role="status">{movePreview.error}</p>{/if}
      {/if}
      <button class="primary" disabled={model.busy || (batch && !movePreview?.count)} type="submit">
        {currentModal === 'move' ? t('Move') : currentModal === 'archive-files' ? t('Archive') : t('Rename')}
      </button>
      {#if resumePalette}<button class="secondary" disabled={model.busy} type="button" onclick={closeModal}>{t("Back to palette")}</button>{/if}
    </form>
  {:else if currentModal === 'insert-template'}
    <TemplateForm paths={availableTemplates} read={readTemplate} busy={model.busy} apply={insertTemplate} />
  {:else if currentModal === 'named-template' && namedTemplate}
    <TemplateForm fixedSource={namedTemplate.markdown} busy={model.busy} apply={submitNamedTemplate} />
  {:else if currentModal === 'selection-template'}
    <form class="modal-form" onsubmit={saveSelectionTemplate}>
      <label for="selection-template-title">{t("File name")}</label>
      <input id="selection-template-title" bind:this={field} bind:value={newTitle} required autocomplete="off" />
      <p class="muted">{t("Create in")} {templateFolder}.</p>
      <button class="primary" disabled={model.busy} type="submit">{t("Save template")}</button>
    </form>
  {:else if currentModal === 'note-from-template' && ruleTemplate}
    {@const rule = ruleTemplate}
    <TemplateForm fixedSource={rule.markdown} busy={model.busy} folder={parentPath(rule.path)} name={fileName(rule.path)}
      fixedName apply={async (_, answers) => { await rule.apply(answers); }} />
  {:else if currentModal === 'note-from-template'}
    <TemplateForm paths={availableTemplates} read={readTemplate} busy={model.busy} folder={templateNoteFolder} bind:name={templateNoteName}
      fixedName={!!templateFolderNotePath} fixedSource={templateNoteSource} initialPath={initialTemplatePath}
      oncreate={templateNoteSource === undefined ? openTemplateFromPicker : undefined} apply={createNoteFromTemplate} />
  {:else if currentModal === 'daily-template' && journalTemplate}
    <TemplateForm fixedSource={journalTemplate.markdown} submitLabel={t('Create note')} busy={model.busy} apply={(_, answers) => { finishJournalTemplate(answers); closeModal(); }} />
  {:else if currentModal === 'note-feed' && noteFeed && noteFeed.vault === model.vault}
    {@const feed = noteFeed}
    {#key feed}
      <p class="modal-form muted">{feed.label}</p>
      {#await import('./components/NoteFeed.svelte') then { default: NoteFeed }}
        <NoteFeed paths={feed.paths} newest={feed.newest} read={(path) => model.previewNote(path, feed.vault)}
          preview={{ vault: feed.vault, resolver: model.resolver, readNote: readPreviewNote, renderInBackground: renderLargePreview, pluginSyntax, pluginSerializers, listPattern }}
          onopen={(path) => { closeModal(); void openFileTab(path); }}
          onnavigate={(link) => { closeModal(); void navigate(link); }} />
      {:catch}
        <p class="modal-form" role="alert">{t('Could not load the note feed.')}</p>
      {/await}
    {/key}
  {:else if currentModal === 'journal-calendar'}
    <JournalCalendar month={journalMonth} settings={builtInSettings.journal} paths={journalPaths}
      {activePath} sourceFor={journalSource} disabled={workspaceBusy || journalRunning}
      onmonthchange={(month) => journalMonth = month} onopen={openCalendarNote} ondock={dockJournalCalendar} />
  {:else if currentModal === 'journal-date'}
    <form class="modal-form" onsubmit={submitJournalDate}>
      <label for="journal-date">{t("Date")}</label>
      <input id="journal-date" bind:this={field} bind:value={newTitle} required autocomplete="off" placeholder={t('{example} or yesterday', { example: journalDateExamples[journalDateKind] })} />
      <label for="journal-date-kind">{t("Note type")}</label>
      <select id="journal-date-kind" bind:value={journalDateKind}>
        {#each journalKinds as kind (kind)}
          <option value={kind}>{journalDateLabels[kind]}</option>
        {/each}
      </select>
      <button class="primary" disabled={model.busy || journalRunning} type="submit">{t("Open note")}</button>
    </form>
  {:else if currentModal === 'append-note' && appendTarget}
    {@const destination = appendTarget.destination}
    <form class="modal-form" onsubmit={submitAppendNote}>
      {#if typeof destination === 'object'}
        <p class="muted">{destination.path}</p>
        <label for="append-heading">{t("Append to")}</label>
        <select id="append-heading" bind:value={appendHeading} disabled={appendHeadingsLoading || model.busy}>
          <option value={-1}>{t("End of note")}</option>
          {#each appendHeadings as heading, index (heading.id)}
            <option value={index}>{' '.repeat(heading.indent)}{heading.title}</option>
          {/each}
        </select>
        {#if appendHeadingsLoading}<p class="muted" role="status">{t("Reading headings…")}</p>{/if}
        {#if modalError}<button type="button" class="secondary" disabled={model.busy || appendHeadingsLoading} onclick={refreshAppendHeadings}>{t("Refresh headings")}</button>{/if}
      {:else}
        {@const label = currentJournalLabels[destination]}
        <p class="muted">{label[0].toUpperCase() + label.slice(1)}</p>
      {/if}
      <label for="append-text">{t("Markdown to append")}</label>
      <textarea id="append-text" bind:this={appendField} bind:value={appendText} rows="5" required disabled={model.busy}></textarea>
      <button class="primary" disabled={model.busy || !appendText.trim() || appendHeadingsLoading || (typeof destination === 'string' && journalRunning)} type="submit">{t("Append")}</button>
    </form>
  {:else if currentModal === 'linked-note'}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void createLinkedNote(linkedNotePath, focusedPane); }}>
      <p>{t("Create")} <strong>{linkedNotePath}</strong>?</p>
      <button class="primary" disabled={model.busy} type="submit"><Plus size={16} /> {t("Create note")}</button>
    </form>
  {:else if currentModal === 'new' || currentModal === 'new-folder-note' || currentModal === 'new-template'}
    <form class="modal-form" onsubmit={createNote}>
      <label for="new-title">{t("File name")}</label>
      <input id="new-title" bind:this={field} bind:value={newTitle} required readonly={currentModal === 'new-folder-note'}
        autocomplete="off" placeholder={t("Untitled")} disabled={!!defaultTemplateRequest} />
      <p class="muted">{t("Create in")} {(currentModal === 'new-template' ? templateFolder : newNoteFolder) || 'the project root'}.</p>
      {#if currentModal === 'new-template'}
        <label for="template-markdown">{t("Template Markdown")}</label>
        <textarea id="template-markdown" bind:value={templateDraft} rows="8" spellcheck="false" disabled={model.busy}></textarea>
      {/if}
      <button class="primary" disabled={model.busy || !!defaultTemplateRequest} type="submit"><Plus size={16} /> {currentModal === 'new-template' ? t('Create template') : t('Create note')}</button>
      {#if currentModal === 'new-template' && creatingTemplateFromPicker}
        <button class="secondary" type="button" disabled={model.busy} onclick={() => showModal('note-from-template')}>{t("Back to templates")}</button>
      {/if}
      {#if creatingNote}
        {#if newNoteDefaultTemplate}
          <p class="muted">{t("Default template ·")} {newNoteDefaultTemplate}</p>
          <button class="secondary" type="submit" value="plain" disabled={model.busy || !!defaultTemplateRequest}>{t("Create without template")}</button>
        {/if}
        <button class="secondary" type="button" disabled={model.busy || !!defaultTemplateRequest} onclick={() => openNoteFromTemplate()}>{t("Use template")}</button>
      {/if}
    </form>
   {:else if currentModal === 'capture' && mobileApp && mobileCapture}
     {@const draft = mobileCapture}
     {@const destination = draft.destination ?? mobileCaptureDefault ?? quickCapturePath}
     {@const destinationName = destination === 'today' ? t('Today’s note') : destination || t('Destination note')}
     {@const otherDrafts = mobileCaptureDrafts.filter(({ id, project, finished }) => !finished && id !== draft.id && (project === null || project === vaultKey))}
     <form class="modal-form mobile-capture-form" onsubmit={saveMobileCapture}>
      <div class="mobile-capture-fields">
       <label class="visually-hidden" for="capture-text">{t('Capture text')}</label>
       <textarea id="capture-text" rows="4" placeholder={t('Capture a thought…')} value={draft.text} required={!draft.files?.length}
         readonly={mobileCaptureSaving || model.managingFiles}
         onkeydown={submitCaptureShortcut}
         oninput={(event) => updateMobileCapture({ ...draft, text: event.currentTarget.value })}></textarea>
       {#if draft.files?.length}
         <div>
           <strong>{t('Attachments')}</strong>
           <ul>{#each draft.files as file}<li>{file.name}</li>{/each}</ul>
         </div>
       {/if}
       {#if mobileCaptureCustom}
         <label for="capture-path">{t('Destination note')}</label>
         <input id="capture-path" value={draft.destination ?? ''} required placeholder={t('Folder/Note.md')}
           readonly={mobileCaptureSaving || model.managingFiles}
           oninput={(event) => updateMobileCapture({ ...draft, destination: event.currentTarget.value })} />
       {/if}
       {#if mobileCaptureOptions}
         {#if model.vault}
           {@const todayPath = journalNote('daily', new Date(), builtInSettings.journal.daily).path}
           {@const recent = [...new Set([activePath, ...recentPalettePaths])]
             .filter((path) => path !== todayPath && path !== quickCapturePath && model.notes.some((note) => note.path === path)).slice(0, 8)}
           <label for="capture-destination">{t('Capture destination')}</label>
           <select id="capture-destination" value={mobileCaptureCustom ? '' : destination} disabled={mobileCaptureSaving}
             onchange={(event) => {
               const choice = event.currentTarget.value;
               mobileCaptureCustom = !choice;
               updateMobileCapture({ ...draft, destination: choice });
             }}>
             <option value={quickCapturePath}>{quickCapturePath}</option>
             <option value="today">{t('Today’s note')} · {todayPath}</option>
             {#if destination && destination !== 'today' && destination !== quickCapturePath && !recent.includes(destination) && !mobileCaptureCustom}
               <option value={destination}>{destination}</option>
             {/if}
             {#each recent as path (path)}<option value={path}>{path}</option>{/each}
             <option value="">{t('Enter a note path')}</option>
           </select>
           <button class="secondary" type="button" disabled={mobileCaptureSaving || !destination || destination === (mobileCaptureDefault ?? quickCapturePath)}
             onclick={() => saveMobileCaptureDefault(destination)}>{t('Make default for this project')}</button>
         {/if}
         {#if draft.text || draft.files?.length || draft.destination !== undefined || otherDrafts.length}
           <div class="recovery-actions">
             <button type="button" class="secondary" disabled={mobileCaptureSaving} onclick={() => selectMobileCaptureDraft()}>{t('New capture')}</button>
             {#if draft.text || draft.files?.length || draft.destination !== undefined}
               <button type="button" class="secondary" disabled={mobileCaptureSaving} onclick={discardMobileCapture}>{t('Discard draft')}</button>
             {/if}
           </div>
         {/if}
         {#if otherDrafts.length}
           <p>{t('Saved drafts')}</p>
           {#each otherDrafts as saved (saved.id)}
             <button type="button" class="secondary capture-draft" disabled={mobileCaptureSaving} onclick={() => selectMobileCaptureDraft(saved)}>
               {saved.text.trim().slice(0, 100) || saved.files?.[0]?.name || saved.destination}
             </button>
           {/each}
         {/if}
         {#if model.vault}
           <details>
             <summary>{t('Direct capture shortcut')}</summary>
             <p>{t('A private shortcut can save directly to Quick Capture.md when this project is open. Only share the shortcut with apps you trust.')}</p>
             <div class="recovery-actions">
               <button type="button" class="secondary" disabled={mobileCaptureSaving} onclick={copyDirectCaptureShortcut}>
                 {captureShortcut?.project === vaultKey ? t('Copy shortcut link') : t('Enable and copy shortcut link')}
               </button>
               {#if captureShortcut?.project === vaultKey}
                 <button type="button" class="secondary" disabled={mobileCaptureSaving} onclick={disableDirectCaptureShortcut}>{t('Disable direct capture shortcut')}</button>
               {/if}
             </div>
           </details>
         {/if}
         {#if feedback}<p class="muted" role="status">{feedback}</p>{/if}
       {/if}
      </div>
       <footer class="mobile-capture-actions">
         <button class="secondary capture-destination" type="button" aria-expanded={mobileCaptureOptions} disabled={mobileCaptureSaving}
           onclick={() => {
             mobileCaptureOptions = !mobileCaptureOptions;
             if (mobileCaptureOptions) dialog.querySelector<HTMLTextAreaElement>('#capture-text')?.blur();
           }}>
           {#if model.vault}{model.vault.name} / {destinationName}{:else}{destinationName}{/if}
         </button>
         {#if model.vault}
           <button class="primary" type="submit" disabled={mobileCaptureSaving || model.busy || !hasCaptureContent(draft)}>{t('Save capture')}</button>
         {:else}
           <button class="primary" type="button" disabled={model.busy} onclick={chooseCaptureProject}>{t('Choose project')}</button>
         {/if}
       </footer>
     </form>
   {:else if currentModal === 'capture'}
    <form class="modal-form" onsubmit={saveCapture}>
      {#if capture.path !== undefined}
        <label for="capture-path">{t("Destination note")}</label>
        <input id="capture-path" bind:value={capture.path} placeholder={t("Folder/Note.md")} readonly={model.managingFiles} required />
      {/if}
       <label for="capture-text">{t("Capture text")}</label>
       <textarea id="capture-text" bind:this={field} bind:value={capture.text} rows="7" placeholder={t("Capture a thought…")} readonly={model.managingFiles} required
         onkeydown={submitCaptureShortcut}></textarea>
      {#if model.vault}
        <div class="recovery-actions">
          <button class="primary" type="submit" disabled={model.busy || !capture.text.trim()}><Inbox size={16} /> {t("Save capture")}</button>
          <span class="muted">{model.vault.name}{capture.path === undefined ? ` / ${quickCapturePath}` : ''}</span>
          {#if desktopWindow && !capture.text && capture.path === undefined}
            <button class="secondary" type="button" disabled={openingCaptureWindow || model.busy} onclick={openCaptureWindow}>{t('Open in separate window')}</button>
          {/if}
        </div>
      {:else}
         <button class="secondary" type="button" disabled={model.busy} onclick={chooseCaptureProject}><FolderOpen size={16} /> {t("Choose project")}</button>
      {/if}
    </form>
  {:else if currentModal === 'import-pdf' && model.vault}
    {#key model.vault}
      <PdfImport folder={parentPath(activePath)} taken={new Set(model.entries.map(({ path }) => path.toLowerCase()))} configuredOcr={pdfOcr}
        busy={model.busy} onsave={saveImportedPdf} />
    {/key}
  {:else if currentModal === 'paste'}
    <div class="modal-form">
      <p class="muted">{t("Convert rich text or a PDF to Markdown. Files stay on this device.")}</p>
      <input type="file" accept=".pdf,application/pdf" hidden bind:this={pdfPicker} onchange={(event) => {
        const input = event.currentTarget;
        if (input.files?.length) void importPdf(Array.from(input.files));
        input.value = '';
      }} />
      <div class="recovery-actions">
        <button class="secondary" type="button" onclick={() => pdfPicker?.click()}><FileText size={16} /> {t("Choose PDF")}</button>
        {#if pdfProgress}<button class="secondary" type="button" onclick={cancelPdfImport}>{t("Cancel import")}</button>{/if}
      </div>
      <p class="muted" role="status" hidden={!pdfStatus}>{pdfStatus}</p>
      {#if pdfProgress}<PdfProgressIndicator progress={pdfProgress} />{/if}
      <label class="check-label"><input type="checkbox" bind:checked={pastePlain} /> {t("Keep plain text")}</label>
      {#if desktop}
        <fieldset class="palette-group" aria-busy={ocrSetupBusy}>
          <legend>{t("Scanned PDFs and screenshots (OCR)")}</legend>
          <p class="muted">{t("Download a language once to use OCR offline. See")} <DocsLink path="/import-export/pdf-and-ocr/#recognize-text-with-ocr">{t("OCR setup")}</DocsLink>.</p>
          <label>{t("Recognition language")}
            <select bind:value={ocrLanguage} disabled={ocrSetupBusy || !!pdfProgress}>
              {#each Object.entries(ocrLanguages) as [code, name] (code)}<option value={code}>{name}</option>{/each}
            </select>
          </label>
          <div class="recovery-actions">
            {#if pdfOcr?.mode !== 'best' || pdfOcr.language !== ocrLanguage}
              <button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={enableOcr}>{t("Enable OCR · up to")} {ocrSize} {t("MiB")}</button>
            {/if}
            {#if pdfOcr}<button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={() => { setPdfOcr(); ocrSetupStatus = ''; }}>{t("Turn OCR off")}</button>{/if}
          </div>
          <p class="muted">{pdfOcr ? pdfOcr.mode === 'native' ? t('OCR is on (local Tesseract: {language}).', { language: pdfOcr.language }) : t('OCR is on ({language}).', { language: ocrLanguages[pdfOcr.language] }) : t('OCR is off.')}</p>
          {#if ocrSetupStatus}<p role="status">{ocrSetupStatus}</p>{/if}
           <details>
             <summary>{t("Advanced OCR options")}</summary>
             {#if desktopWindow}
               <label>{t("Local Tesseract language codes")}
                 <input type="text" bind:value={nativeOcrLanguage} disabled={ocrSetupBusy || !!pdfProgress} maxlength="80" placeholder={t("eng or eng+deu")} spellcheck="false" />
               </label>
             {/if}
            <div class="recovery-actions">
              {#if desktopWindow}<button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress || !nativeOcrLanguage.trim()} onclick={() => { setPdfOcr({ mode: 'native', language: nativeOcrLanguage.trim() }); ocrSetupStatus = ''; }}>{t("Use installed Tesseract")}</button>{/if}
              <button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={clearOcr}>{t("Remove OCR downloads")}</button>
            </div>
          </details>
        </fieldset>
      {/if}
      <textarea bind:this={field} bind:value={pasteResult} readonly={!!pdfProgress} aria-label={t("Paste or edit Markdown")} placeholder={t("Paste rich text or a PDF file here")} rows="9"></textarea>
      <button class="primary" disabled={!pasteResult} onclick={() => copy(pasteResult)}><ClipboardPaste size={16} /> {feedback === t('Copied to clipboard') ? t('Copied') : t('Copy Markdown')}</button>
    </div>
  {/if}
  {/if}
{/snippet}

{#if presentation}
   <SlidePresentation source={presentation} desktop={desktopWindow} onclose={() => presentation = undefined} onnavigate={(link) => navigate(link)}
    onerror={(error) => uiError = t('Could not restore the window. {reason}', { reason: message(error) })} />
{/if}
