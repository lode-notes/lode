---
title: What’s new in Lode since v1.5.1
description: See what’s new in Lode’s offline Markdown editor since v1.5.1, including cross-project search, document previews, and scheduled ZIP backups.
sidebar:
  label: In development
---

These changes are in Lode’s development branch. Check [GitHub Releases](https://github.com/lode-notes/lode/releases) for what’s in your download, read the [v1.5.1 release notes](whats-new.md), or see the [official plugin updates](plugin-updates.md).

## Markdown editing and reading

- **Edit code and equations in Live Preview.** Type in fenced code blocks, change the language, and copy the code. Reading view also highlights and copies code. Edit TeX with a live preview and save rendered Mermaid diagrams as PNG or SVG. [Editing guide](../notes/editing.md#edit-fenced-code) · [Export diagrams](../import-export/export.md)
- **Format selected text with shortcuts.** Apply bold, italic, other inline formatting, or heading levels. Matching Markdown pairs and code fences close automatically by default. [Formatting shortcuts](../settings/keyboard-shortcuts.md#format-selected-text) · [Editor settings](../settings/general.md#editor-and-menus)
- **Keep your place.** Remember folded sections per note, focus on the sentence or paragraph you’re writing, and fade lines around the center in distraction-free mode. In Reading view, follow a note link in a sliding panel while keeping the source open. [Writing focus](../notes/editing.md#write-without-distractions) · [Sliding note panels](../notes/editing.md#follow-links-in-sliding-note-panels)
- **Copy and paste Markdown table ranges.** Select, copy, cut, or paste multiple cells. Normal pastes apply directly by default; turn on **Preview table pastes** if you want to review grid changes first. [Table editing](../notes/editing.md#reorder-headings-and-edit-tables)
- **Make notes from lists.** Turn selected list items and their nested content into separate linked notes. [Split or merge notes](projects.md#split-or-merge-notes)
- **Add pronunciation and images.** Use `{text|reading}` for furigana, pinyin, or pronunciation above text. Set a note cover from a local attachment, align individual images, or name a pasted image before saving it. [Pronunciation annotations](../notes/editing.md#add-pronunciation-above-text) · [Images and attachments](../notes/attachments.md)
- **Find a setting or bring your Vim bindings.** Settings groups editor, project file, and backup controls on separate pages with a search box. Set separate Markdown and Vim caret colors or import supported mappings from a `.vimrc` or `init.vim`. Interface animations are on by default; choose **System** to follow your device’s reduced-motion preference. [Settings](../settings/general.md) · [Vim](../settings/keyboard-shortcuts.md#enable-vim-style-editing)

## Search, links, and journals

- **Search across projects on desktop.** In the command palette, use **All projects** to find local Markdown by filename, path, or text across folders you choose. [Cross-project search](../notes/search.md#search-across-projects)
- **Keep searches open and reuse them.** Open results in live search tabs. Name a bookmarked query and use it in other queries, including searches for links to or from its results. [Search tabs](../notes/search.md#open-a-search-in-its-own-tab) · [Saved searches](../notes/search.md#reuse-saved-searches-and-subqueries)
- **Find and replace with regular expressions.** Use capture groups in replacements, include or exclude file paths with globs, and review project-wide changes before applying them. [Find and Replace](../notes/search.md#find-and-replace)
- **Find better matches.** Chinese, Japanese, and Korean searches highlight matches without requiring spaces. Optional desktop semantic search combines keyword and meaning results using local Ollama and reuses embeddings for unchanged paragraphs. Search existing captions or transcripts and jump to the matching time when a recording or clip is linked. [Search guide](../notes/search.md) · [Clipped video captions](../import-export/web-clipper.md)
- **Organize bookmarks and links.** Nest bookmark groups, reorder them, bookmark folders, or import Obsidian note bookmarks. Edit explicit note relationships from the bundled Note Relationships graph, and use wikilink suggestions in note properties. [Bookmarks](projects.md#organize-bookmarks) · [Note relationships](../notes/links.md#navigate-note-relationships) · [Properties](../notes/properties-and-bases.md)
- **Read notes in a feed.** Browse notes from a folder, tag, search, or daily journal in one scrollable view. Dock the journal calendar to keep it open beside your notes. [Note feeds](../notes/search.md#read-notes-as-a-feed) · [Journal calendar](../notes/templates-and-journal.md#open-a-daily-or-weekly-note)
- **Reuse note creation rules.** Save a template, title pattern, and destination as a named command. A template can omit a section if you leave its field blank. Pin a separate Quick Capture window on desktop, or send shared text to Lode from Android. [Templates and Quick Capture](../notes/templates-and-journal.md)

## Projects, files, and storage

- **Browse large projects more easily.** Open a path from the Files address bar, jump to a sibling folder, or preview notes in a folder. Set a different sort per folder or drag files into manual order. Select files and folders together to move, bookmark, copy paths, or trash them. Large trees render rows as you scroll. [Project files](projects.md)
- **Control what travels with a project.** Keep selected preferences in a `.lode` file, or use `lode.ignore` to keep generated files out of Files and Project Search. The ignore file does not change what backups or sync services copy. [Portable settings](projects.md#keep-settings-with-a-project) · [Ignore patterns](projects.md#ignore-generated-files-and-folders)
- **Open local documents without importing them.** Desktop has an **Open files** list with recent items. Open loose Markdown in a separate window or preview PDF, Word `.docx`, images, and supported text files. Edit supported text files in place, or import a Markdown copy. On mobile, supported files open read-only. [Open files outside a project](projects.md#open-a-file-outside-a-project)
- **Work with project attachments.** Preview Word documents, logs, and CSV/TSV files; edit supported local text attachments in source view. Copy an absolute path on desktop, choose a default PDF viewer, or copy a media link at its current playback time. Save new attachments in a subfolder named after the note. [Attachments](../notes/attachments.md) · [PDF viewer setting](../settings/general.md#performance-and-preferences)
- **See what takes up space.** Browse thumbnails in **Attachment Gallery**, filter **Largest Attachments** by size or modified date, and check dates, byte size, or a SHA-256 checksum in **File Info**. Review archive or consolidation changes before applying them. [Attachment storage and cleanup](../notes/attachments.md#inspect-attachment-storage)
- **Open a Git project.** Clone a branch from the desktop project picker. Review which files to bring from an existing folder, keep conflicting copies separate, and recover an existing checkout’s history. With Project Git enabled, the picker and file tree can show the branch and file status. [Clone a project from Git](../workflows/git.md#clone-a-project-from-git)

## Backups, sync, and updates

- **Schedule local ZIP backups.** Set a destination and retention limit on desktop. Back up Markdown only or include attachments, then restore to a new folder. Android and iPhone can export or import project ZIPs manually. [Project ZIP backups](../notes/file-recovery.md#back-up-a-project-as-dated-zips)
- **Review local recovery copies.** Preview a snapshot as formatted Markdown before restoring it. Set an optional age limit on saved snapshots. Lode also avoids false conflicts when a cloud folder reports a change without new file contents. [File Recovery](../notes/file-recovery.md)
- **Manage synced settings and recovery.** Compatible desktop builds show saved-copy conflicts for review and display the cloud export deadline when access ends. Keep a project’s `.lode` file in Sync or exclude it from uploads. For your own desktop sync service, see the [Nextcloud and Syncthing guides](../settings/self-hosted-sync.md). [Lode Sync](../settings/sync.md)
- **Update on quit.** Opt in to background downloads and installation when you quit on supported desktop builds. Linux AppImage releases include metadata that compatible tools can use for smaller delta downloads. [Desktop updates](install.md#update-lode)
