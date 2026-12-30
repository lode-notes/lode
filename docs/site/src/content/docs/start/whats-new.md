---
title: What’s new in Lode
description: Lode release notes for Markdown project ZIP backups, cross-project search, Live Preview editing, interface translations, and new editing, capture, and Sync features.
sidebar:
  label: What’s new
---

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

- **Project ZIP backup and restore.** Schedule dated ZIPs in **Settings → Backups** on desktop. Restore a ZIP to a new folder, or export and import manually on mobile. [Project ZIP backup guide](../notes/file-recovery.md#back-up-a-project-as-dated-zips)
- **Search and navigation.** Choose **All projects** in the desktop command palette to search multiple local folders. Keep live search tabs open, reuse saved queries, or read notes in a feed. [Project Search](../notes/search.md)
- **Markdown editing.** Edit fenced code, table ranges, and TeX equations in Live Preview. Remember folded sections and follow links in sliding Reading panels. [Markdown editing](../notes/editing.md)
- **Local documents and plugins.** Preview PDFs, Word files, and supported text files outside a project. The official catalog now selects compatible packages by Lode version. [Open a file outside a project](projects.md#open-a-file-outside-a-project) · [Official plugin updates](plugin-updates.md)

[All v1.6.0 core changes](in-development.md)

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
