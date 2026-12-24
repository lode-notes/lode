---
title: What’s new in Lode since v1.4.4
description: Explore upcoming Lode features for offline Markdown notes, including Vim mappings, YAML defaults, community themes, local MCP sharing, and Linux ARM64 packages.
sidebar:
  label: What’s new
---

These changes are in development for Lode v1.5.0. Use [GitHub Releases](https://github.com/lode-notes/lode/releases) to check what’s available for your platform or [compare the source with v1.4.4](https://github.com/lode-notes/lode/compare/v1.4.4...main).

## Markdown notes and workspace

- **Folder notes and new notes.** New folders get a matching Markdown note by default. New notes without a template start without an inserted H1. Set default YAML fields, use **Add YAML** on a blank note, or create a reusable template from the new-note picker. [Folder notes](projects.md#folder-notes) · [New note settings](../settings/general.md#links-and-project-files)
- **Live Preview and Vim.** Link syntax appears when the caret enters the link, and nested lists have wider indent spacing. Vim gains additional motions, mode-specific mappings, and an optional system clipboard. The Code Block Navigation plugin adds offline syntax-aware navigation for supported fences on compatible desktop builds. [Markdown editing](../notes/editing.md) · [Vim-style editing](../settings/keyboard-shortcuts.md#enable-vim-style-editing)
- **Workspace layout.** Each pane uses one tab row. Controls stay in place when switching notes, empty panes have simpler actions, and indentation guides help trace nested folders and outlines. The Balanced preset restores the standard editor width. Dialog blur, hover previews, and smooth navigation scrolling are enabled on fresh profiles. [Appearance and layout](../settings/appearance-and-layout.md) · [Performance preferences](../settings/general.md#performance-and-preferences)

## Languages, themes, and offline controls

- **Interface languages.** Choose from 20 languages, including Arabic with a right-to-left interface. Windows setup can set the initial language and the portable build has a first-launch picker. [Interface language](../settings/general.md#interface-language)
- **Community themes.** Browse and install color palettes or approve advanced CSS themes that restyle the full interface. Installed themes work offline. [Community themes](../settings/appearance-and-layout.md#browse-community-themes)
- **Offline mode.** Pause network features such as Sync, catalog refreshes, and update checks. Use a separate opt-in to load remote images, audio, and video when online. [Offline mode and remote media](../settings/general.md#offline-mode-and-remote-media)

## Local MCP for Markdown notes

With a compatible desktop build and Lode AI package, approve an external MCP client for a folder of saved notes. Clients can search notes and backlinks, cite passages, query properties and tasks, and review recent changes. Optionally include PDF text and local semantic search, or enable proposals for drafts and edits you can review in Lode. [Connect external MCP tools](../settings/plugins.md#connect-external-mcp-tools)

## Windows, Linux, and iPhone builds

- **Windows setup.** The installer uses the Lode icon and graphite artwork on its welcome and setup screens. Windows still uses its standard installer controls and localized text.

- **Linux x64 and ARM64.** The release workflow builds Debian packages, AppImages, Fedora RPMs with OpenSSL 3 dependencies, and Flatpak bundles. A Nix flake supports both architectures. Check release assets for availability. [Install Lode on Linux](install.md#install-on-linux-beta)
- **Release downloads.** GitHub release descriptions can include a platform download guide generated from the files attached to each release. iPhone simulator builds use a macOS 26 runner and remain Xcode Simulator previews. [Install Lode](install.md)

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
