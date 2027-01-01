---
title: What’s new in Lode
description: Lode release notes for Markdown project ZIP backups, cross-project search, Live Preview editing, interface translations, and new editing, capture, and Sync features.
sidebar:
  label: What’s new
---

## Lode v1.6.3

[Download v1.6.3](https://github.com/lode-notes/lode/releases/tag/v1.6.3) · [Compare with v1.6.2](https://github.com/lode-notes/lode/compare/v1.6.2...v1.6.3)

- **Projects and workspace.** Open multiple desktop project windows, restore file tabs and focused panes when reopening a project, and use the pane layout picker from the tool rail. Quick Open returns to the tab bar and can search by meaning using the local model. Cloned and restored projects remember folder access. File and folder menus add location actions.
- **Markdown editing.** Pasted numbered lists preserve decimal numbering and stay separate from preceding outlines. Switch list styles from the toolbar, see Live Preview bullets while typing, and search code-fence languages in the language picker.
- **Tags.** Review bulk tag changes from the Tag Browser, including rename, move, and removal actions.
- **Offline mode and updates.** Fresh profiles start offline. Plugin catalog access requires an explicit choice, and the plugin store can turn Offline mode off. Scheduled update checks are opt-in and stay quiet. Windows NSIS upgrades reuse the existing installation without an uninstall prompt.
- **Plugin updates.** Review and install individual updates or a batch from the catalog. Lode AI appears first in Official plugins. Plugin authors can bundle per-language JSON catalogs with the starter's local translator. [Official plugin changes](plugin-updates.md#plugin-updates-for-lode-v163)
- **Lode AI.** The compatible plugin adds a searchable model picker, supported thinking and speed preferences, guided chat, contextual drafts, workflow progress and cancellation, cited Project Search answers, Office chat attachments, and project actions that require review and approval. AI 0.6.1 and Auto-scroll Reading 0.1.2 include plugin-local translations.
- **Translations and mobile source.** All 19 non-English app catalogs cover the newly marked interface strings. Compatible iOS builds can capture shared photos and files. The published iOS download is a simulator build; it is not an iPhone installation package.

Windows and Linux x64/ARM64 packages, unsigned macOS Intel/Apple silicon app ZIPs, and an Apple silicon iOS simulator ZIP are attached to this release. Windows downloads are not Authenticode signed; macOS ZIPs are not notarized and may be blocked by macOS. Android and physical iPhone distribution packages are unavailable without release signing credentials. Existing mobile users should keep their installed version. See [installation](install.md) and the release assets for exact availability.

Lode Sync retains the v1.6.2 features below. This release fixes the offline default used by Sync's automated tests; it does not announce a new hosted Sync backend release. Meeting Notes connected-calendar changes remain pending OAuth configuration and are not in the published plugin catalog.

## Lode v1.6.2

Lode v1.6.2 adds these editor, project, mobile, update, and Sync features. The compatible official plugin releases add scanning, attachment search, image search, and hosted AI provider presets.

- **Editing and export.** Paste copied tables directly as Markdown, including inline links in HTML cells. Smart paste preserves periods in headings. On desktop, **Print and export** opens with the document preview visible and stays open after saving a PDF. [Paste as Markdown](../import-export/paste.md) · [Print and export](../import-export/export.md)
- **Projects and tabs.** Desktop startup can reopen the last project. The streamlined project picker keeps recent and favorite projects close, and the tab dropdown includes the file picker. [Projects and local files](projects.md)
- **Mobile capture.** Save a draft to a chosen note or journal, resume drafts after a restart, and review shared text or links before saving. Android offers a capture widget. The iPhone share extension is available in compatible builds. [Mobile capture and shortcuts](../notes/templates-and-journal.md#capture-an-idea-without-switching-notes)
- **Windows updates.** Signed updates can replace a supported Windows install or standalone portable executable in place. [Update Lode](install.md#update-lode)
- **Lode Sync.** Opt in to shared writing defaults per device, verify a project against the cloud index, resume interrupted attachment uploads, and review or merge overlapping edits from the original note. Desktop uploads batch changes, and connected devices can receive a signal when there are new revisions to fetch. [Lode Sync](../settings/sync.md#sync-changes-in-lode-v162)
- **Official plugins and browser capture.** Official packages add document and business card scanning, Office attachment search, photo and handwriting search, and more hosted AI provider presets. Web Clipper adds new capture modes and attachment options. [Plugin updates](plugin-updates.md#plugin-updates-in-lode-v162) · [Web Clipper](../import-export/web-clipper.md)

## Lode v1.6.1

[Download v1.6.1](https://github.com/lode-notes/lode/releases/tag/v1.6.1) · [Compare with v1.6.0](https://github.com/lode-notes/lode/compare/v1.6.0...v1.6.1)

Lode v1.6.1 expands offline interface translations across all 19 non-English interface languages. Choose **Settings → General → Interface language**, or select **System** to follow your device.

- More labels, menus, commands, and prompts are translated for project ZIP backups, file and attachment tools, the editor, search, bookmarks, journal, and workspace settings.
- More status and error messages follow the selected language, including messages from the search worker, backup and restore, mobile ZIP import, and the native Project Terminal confirmation.

[Interface language guide](../settings/general.md#interface-language) · [Translation workflow for contributors](https://github.com/lode-notes/lode/blob/main/docs/localization.md)

## Lode v1.6.0

[Download v1.6.0](https://github.com/lode-notes/lode/releases/tag/v1.6.0) · [Compare with v1.5.1](https://github.com/lode-notes/lode/compare/v1.5.1...v1.6.0)

### Markdown editing and reading

- **Edit code and equations in Live Preview.** Type in fenced code blocks, change the language, and copy the code. Reading view also highlights and copies code. Edit TeX with a live preview and save rendered Mermaid diagrams as PNG or SVG. [Editing guide](../notes/editing.md#edit-fenced-code) · [Export diagrams](../import-export/export.md)
- **Format selected text with shortcuts.** Apply bold, italic, other inline formatting, or heading levels. Matching Markdown pairs and code fences close automatically by default. [Formatting shortcuts](../settings/keyboard-shortcuts.md#format-selected-text) · [Editor settings](../settings/general.md#editor-and-menus)
- **Keep your place.** Remember folded sections per note, focus on the sentence or paragraph you’re writing, and fade lines around the center in distraction-free mode. In Reading view, follow a note link in a sliding panel while keeping the source open. [Writing focus](../notes/editing.md#write-without-distractions) · [Sliding note panels](../notes/editing.md#follow-links-in-sliding-note-panels)
- **Copy and paste Markdown table ranges.** Select, copy, cut, or paste multiple cells. Normal pastes apply directly by default; turn on **Preview table pastes** if you want to review grid changes first. [Table editing](../notes/editing.md#reorder-headings-and-edit-tables)
- **Make notes from lists.** Turn selected list items and their nested content into separate linked notes. [Split or merge notes](projects.md#split-or-merge-notes)
- **Add pronunciation and images.** Use `{text|reading}` for furigana, pinyin, or pronunciation above text. Set a note cover from a local attachment, align individual images, or name a pasted image before saving it. [Pronunciation annotations](../notes/editing.md#add-pronunciation-above-text) · [Images and attachments](../notes/attachments.md)
- **Find a setting or bring your Vim bindings.** Settings groups editor, project file, and backup controls on separate pages with a search box. Set separate Markdown and Vim caret colors or import supported mappings from a `.vimrc` or `init.vim`. Interface animations are on by default; choose **System** to follow your device’s reduced-motion preference. [Settings](../settings/general.md) · [Vim](../settings/keyboard-shortcuts.md#enable-vim-style-editing)

### Search, links, and journals

- **Search across projects on desktop.** In the command palette, use **All projects** to find local Markdown by filename, path, or text across folders you choose. [Cross-project search](../notes/search.md#search-across-projects)
- **Keep searches open and reuse them.** Open results in live search tabs. Name a bookmarked query and use it in other queries, including searches for links to or from its results. [Search tabs](../notes/search.md#open-a-search-in-its-own-tab) · [Saved searches](../notes/search.md#reuse-saved-searches-and-subqueries)
- **Find and replace with regular expressions.** Use capture groups in replacements, include or exclude file paths with globs, and review project-wide changes before applying them. [Find and Replace](../notes/search.md#find-and-replace)
- **Find better matches.** Chinese, Japanese, and Korean searches highlight matches without requiring spaces. Optional desktop semantic search combines keyword and meaning results using local Ollama and reuses embeddings for unchanged paragraphs. Search existing captions or transcripts and jump to the matching time when a recording or clip is linked. [Search guide](../notes/search.md) · [Clipped video captions](../import-export/web-clipper.md)
- **Organize bookmarks and links.** Nest bookmark groups, reorder them, bookmark folders, or import Obsidian note bookmarks. Edit explicit note relationships from the bundled Note Relationships graph, and use wikilink suggestions in note properties. [Bookmarks](projects.md#organize-bookmarks) · [Note relationships](../notes/links.md#navigate-note-relationships) · [Properties](../notes/properties-and-bases.md)
- **Read notes in a feed.** Browse notes from a folder, tag, search, or daily journal in one scrollable view. Dock the journal calendar to keep it open beside your notes. [Note feeds](../notes/search.md#read-notes-as-a-feed) · [Journal calendar](../notes/templates-and-journal.md#open-a-daily-or-weekly-note)
- **Reuse note creation rules.** Save a template, title pattern, and destination as a named command. A template can omit a section if you leave its field blank. Pin a separate Quick Capture window on desktop, or send shared text to Lode from Android. [Templates and Quick Capture](../notes/templates-and-journal.md)

### Projects, files, and storage

- **Browse large projects more easily.** Open a path from the Files address bar, jump to a sibling folder, or preview notes in a folder. Set a different sort per folder or drag files into manual order. Select files and folders together to move, bookmark, copy paths, or trash them. Large trees render rows as you scroll. [Project files](projects.md)
- **Control what travels with a project.** Keep selected preferences in a `.lode` file, or use `lode.ignore` to keep generated files out of Files and Project Search. The ignore file does not change what backups or sync services copy. [Portable settings](projects.md#keep-settings-with-a-project) · [Ignore patterns](projects.md#ignore-generated-files-and-folders)
- **Open local documents without importing them.** Desktop has an **Open files** list with recent items. Open loose Markdown in a separate window or preview PDF, Word `.docx`, images, and supported text files. Edit supported text files in place, or import a Markdown copy. On mobile, supported files open read-only. [Open files outside a project](projects.md#open-a-file-outside-a-project)
- **Work with project attachments.** Preview Word documents, logs, and CSV/TSV files; edit supported local text attachments in source view. Copy an absolute path on desktop, choose a default PDF viewer, or copy a media link at its current playback time. Save new attachments in a subfolder named after the note. [Attachments](../notes/attachments.md) · [PDF viewer setting](../settings/general.md#performance-and-preferences)
- **See what takes up space.** Browse thumbnails in **Attachment Gallery**, filter **Largest Attachments** by size or modified date, and check dates, byte size, or a SHA-256 checksum in **File Info**. Review archive or consolidation changes before applying them. [Attachment storage and cleanup](../notes/attachments.md#inspect-attachment-storage)
- **Open a Git project.** Clone a branch from the desktop project picker. Review which files to bring from an existing folder, keep conflicting copies separate, and recover an existing checkout’s history. With Project Git enabled, the picker and file tree can show the branch and file status. [Clone a project from Git](../workflows/git.md#clone-a-project-from-git)

### Backups, sync, and updates

- **Schedule local ZIP backups.** Set a destination and retention limit on desktop. Back up Markdown only or include attachments, then restore to a new folder. Android and iPhone can export or import project ZIPs manually. [Project ZIP backups](../notes/file-recovery.md#back-up-a-project-as-dated-zips)
- **Review local recovery copies.** Preview a snapshot as formatted Markdown before restoring it. Set an optional age limit on saved snapshots. Lode also avoids false conflicts when a cloud folder reports a change without new file contents. [File Recovery](../notes/file-recovery.md)
- **Manage synced settings and recovery.** Compatible desktop builds show saved-copy conflicts for review and display the cloud export deadline when access ends. Keep a project’s `.lode` file in Sync or exclude it from uploads. For your own desktop sync service, see the [Nextcloud and Syncthing guides](../settings/self-hosted-sync.md). [Lode Sync](../settings/sync.md)
- **Update on quit.** Opt in to background downloads and installation when you quit on supported desktop builds. Linux AppImage releases include metadata that compatible tools can use for smaller delta downloads. [Desktop updates](install.md#update-lode)
- **Official plugin updates.** The official catalog selects compatible packages by Lode version. [Plugin updates](plugin-updates.md)

## Lode v1.5.1

[Download v1.5.1](https://github.com/lode-notes/lode/releases/tag/v1.5.1) · [Compare with v1.4.4](https://github.com/lode-notes/lode/compare/v1.4.4...v1.5.1)

### Markdown notes and workspace

- **Folder notes and new notes.** New folders get a matching Markdown note by default. New notes without a template start without an inserted H1. Set default YAML fields, use **Add YAML** on a blank note, or create a reusable template from the new-note picker. [Folder notes](projects.md#folder-notes) · [New note settings](../settings/general.md#links-and-project-files)
- **Live Preview and Vim.** Link syntax appears when the caret enters the link, and nested lists have wider indent spacing. Vim gains additional motions, mode-specific mappings, and an optional system clipboard. The Code Block Navigation plugin adds offline syntax-aware navigation for supported fences on compatible desktop builds. [Markdown editing](../notes/editing.md) · [Vim-style editing](../settings/keyboard-shortcuts.md#enable-vim-style-editing)
- **Workspace layout.** Each pane uses one tab row. Controls stay in place when switching notes, empty panes have simpler actions, and indentation guides help trace nested folders and outlines. The Balanced preset restores the standard editor width. Dialog blur, hover previews, and smooth navigation scrolling are enabled on fresh profiles. [Appearance and layout](../settings/appearance-and-layout.md) · [Performance preferences](../settings/general.md#performance-and-preferences)

### Languages, themes, and offline controls

- **Interface languages.** Choose from 20 languages, including Arabic with a right-to-left interface. Windows setup can set the initial language and the portable build has a first-launch picker. [Interface language](../settings/general.md#interface-language)
- **Community themes.** Browse and install color palettes or approve advanced CSS themes that restyle the full interface. Installed themes work offline. [Community themes](../settings/appearance-and-layout.md#browse-community-themes)
- **Offline mode.** Pause network features such as Sync, catalog refreshes, and update checks. Use a separate opt-in to load remote images, audio, and video when online. [Offline mode and remote media](../settings/general.md#offline-mode-and-remote-media)

### Local MCP for Markdown notes

With a compatible desktop build and Lode AI package, approve an external MCP client for a folder of saved notes. Clients can search notes and backlinks, cite passages, query properties and tasks, and review recent changes. Optionally include PDF text and local semantic search, or enable proposals for drafts and edits you can review in Lode. [Connect external MCP tools](../settings/plugins.md#connect-external-mcp-tools)

### Windows, Linux, and iPhone builds

- **Windows setup.** All 20 app languages are available in setup. The welcome and setup screens use the Lode icon and graphite artwork.

- **Linux x64 and ARM64.** The release workflow builds Debian packages, AppImages, Fedora RPMs with OpenSSL 3 dependencies, and Flatpak bundles. A Nix flake supports both architectures. Check release assets for availability. [Install Lode on Linux](install.md#install-on-linux-beta)
- **Release downloads.** The GitHub release includes a download guide for each platform. The iPhone preview runs in Xcode Simulator on Apple silicon. [Install Lode](install.md)

## Lode v1.4.4

### Workspace and editing

- Use the workspace toolbar to switch projects and change pane layouts. Reopen recent projects directly, see current shortcuts in tooltips, and scale interface controls independently of note text. [Arrange the editor and sidebars](../settings/appearance-and-layout.md#arrange-the-editor-and-sidebars)
- Choose a paste format after pasting. The available options depend on the clipboard content and include Markdown and HTML formats. [Paste and clean up](../import-export/paste.md)
- Distraction-free typewriter context follows scrolling. Live Preview places the caret more reliably on headings, and editor fold arrows can be hidden. [Write without distractions](../notes/editing.md#write-without-distractions)

### Project files and search

- Create missing folder notes from the command palette and see each folder note once in **Files**. [Folder notes](projects.md#folder-notes)
- Project refresh reuses existing note analysis and updates the search index incrementally. [Search notes](../notes/search.md)
- Lode checks for concurrent edits when moving notes and preserves Unix file permissions when saving them.

[v1.4.4 release notes and downloads](https://github.com/lode-notes/lode/releases/tag/v1.4.4)
