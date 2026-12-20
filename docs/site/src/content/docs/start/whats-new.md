---
title: Lode changes since v1.4.2
description: Review changes after Lode v1.4.2 to editing, search, Sync, downloads, and official plugins.
sidebar:
  label: What’s new
---

These changes are in Lode’s development branch or in separately versioned official plugins. Check [GitHub Releases](https://github.com/lode-notes/lode/releases) for features in your installed app, and [refresh the official plugin catalog](../settings/plugins.md#downloadable-official-plugins) for compatible plugin updates. See the [commits since v1.4.2](https://github.com/lode-notes/lode/compare/v1.4.2...main) for the source history.

## Editing and organizing

- Set **Files** and **Outline** independently in each pane, jump between panes with keyboard shortcuts, and use the focused pane’s accent outline and active title to find your place. [Arrange the editor and sidebars](../settings/appearance-and-layout.md#arrange-the-editor-and-sidebars)
- Preview a spreadsheet range before pasting into a Markdown table. Repair missing cells and malformed dividers from the command palette. [Edit tables](../notes/editing.md#reorder-headings-and-edit-tables)
- Search files directly in a folder with `folder:` or find the destinations of a note’s links with `linksfrom:`. Exact path filters handle equivalent Unicode spellings, and line searches work with Windows and Unix line endings. [Search syntax](../notes/search.md#search-syntax-by-example)
- Define typed properties for a tag, and use Dataview `TASK` and `CALENDAR` alongside `TABLE` and `LIST`. [Properties and Bases](../notes/properties-and-bases.md)
- Link to a note in another desktop project, view `.xlsx` worksheets offline, and copy attachment templates into a note. [Cross-project links](../notes/links.md#link-to-a-note-in-another-project) · [Attachments](../notes/attachments.md)
- Reuse supported Templater commands, open monthly and yearly notes, and append directly to a journal or another note. Start captures from an Android home-screen widget or a mobile shortcut. [Templates, journal, and capture](../notes/templates-and-journal.md)

## Downloads, updates, and Sync

- Linux packaging adds an x86-64 AppImage and Flatpak store metadata. The macOS workflow produces a signed and notarized universal DMG for Apple silicon and Intel. Check the download page for available assets. [Install Lode](install.md)
- Updater-enabled Windows installers, Linux AppImages, and macOS apps can download and apply signed updates from **Settings → General → Updates**. [Update Lode](install.md#update-lode)
- Turn on paid Sync from one desktop setup flow and open a cloud project in a new local folder on a second desktop. Compatible Android and iPhone builds queue Markdown creation, edits, renames, and deletions offline, open synced attachments on demand, and preserve overlapping edits as recovered copies. [Lode Sync](../settings/sync.md)

## Official plugins

- **Project Git 0.3.0** adds opt-in scheduling for committed changes and an editor for Markdown conflicts on compatible desktop builds. [Project Git](../workflows/git.md)
- **Visual Workspace 0.2.0** adds Canvas creation and editing. **Tasks and Planning 0.2.0** edits existing Markdown Kanban boards. **Flashcard Review 0.2.0** supports tag-filtered review. [Visual Workspace](../workflows/visual-workspace.md) · [Tasks and Planning](../workflows/tasks.md) · [Flashcard Review](../workflows/flashcards.md)
- **Project Publish 0.2.0** adds live browser previews on compatible desktop builds. **Pandoc Export 0.1.1** remembers format options, and **Offline Charts 0.1.1** reads local TSV files. [Publish](../import-export/publish.md) · [Pandoc Export](../import-export/export.md#export-to-word-and-other-formats-with-pandoc) · [Offline Charts](../workflows/charts.md)
- The catalog includes IronCalc Spreadsheets, Excalidraw, Project Importer, Spell Check, Auto-scroll Reading, and Recipe Cards. [Official plugins](../settings/plugins.md#downloadable-official-plugins)
- On compatible desktop builds, open Lode AI directly from a folder and review note excerpts from that folder before sending a question. [Lode AI](../settings/plugins.md#use-lode-ai)
- Trusted attachment editors can use the optional `projectFiles.replace` API to save changes with a file version check. [Plugin compatibility](../settings/plugin-compatibility.md)
