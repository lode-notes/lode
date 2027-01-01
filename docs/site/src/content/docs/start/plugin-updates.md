---
title: Official Lode plugin updates since v1.5.1
description: See updates to Lode’s Markdown plugins for local AI, Kanban, Canvas, publishing, offline transcription, and more.
sidebar:
  label: Plugin updates
---

These updates require [Lode 1.6.2 or later](install.md#update-lode). After upgrading, open **Settings → Official plugins** to install or update packages from the compatible catalog. Older builds keep their existing listings. See [official plugin releases](https://github.com/lode-notes/official-plugins/releases) for package versions and supported platforms.

## Plugin updates for Lode v1.6.3

Use Lode 1.6.3 for the matching host features. In **Settings → Official plugins**, review each available update or install a batch. Open the catalog explicitly when Offline mode is enabled.

| Plugin | Version | Changes |
| --- | --- | --- |
| Lode AI | 0.6.1 | Searchable model picker, thinking and speed preferences where supported, guided chat, contextual drafts, workflow progress and cancellation, cited Project Search answers, Office chat attachments, reviewed project actions, and plugin-local translations. |
| Auto-scroll Reading | 0.1.2 | Plugin-local translations across all 19 non-English interface languages. Choose the plugin language in its settings. |

Meeting Notes 0.2.0 connected calendars remain unpublished pending provider OAuth settings. Its catalog entry remains 0.1.0 with local calendar exports. Plugin versions are independent of the app version.

## Plugin updates in Lode v1.6.2

These official plugin updates are available in the Lode v1.6.2 catalog. Open **Settings → Official plugins** to install them.

| Plugin | Package and app requirements | What’s new |
| --- | --- | --- |
| [Import & Capture](../workflows/import-inbox.md#scan-documents-and-business-cards) | 0.4.0. Use a compatible mobile build for direct camera capture. | Straighten and reorder photos into a PDF linked from the note. Recognize business card text on-device and review the fields before creating a linked contact note. |
| [Document Preview](../notes/search.md#search-inside-word-excel-and-powerpoint) | 0.2.0 and a desktop build with attachment search support. | Search Word, Excel, and PowerPoint project attachments offline and open read-only text excerpts at the match. |
| [Lode Images](../notes/attachments.md#search-photos-and-handwriting) | 0.3.1 and a desktop build with the local image-search bridge. | Use an optional loopback vision model to index photo subjects and handwriting independently, then preview matching regions. |
| [Lode AI](../settings/plugins.md#use-lode-ai) | 0.4.1 on compatible desktop builds. | Connect to DeepSeek, Moonshot AI (Kimi), Z.ai (GLM), or Mistral using your own provider key. |

## Updates that replace standalone plugins

| Plugin update | What to do after updating |
| --- | --- |
| [Lode Writing Tools](../settings/plugins.md#use-lode-writing-tools) replaces **Spell Check** and includes **Writing Completions**. | Update Spell Check in place to keep its spelling preferences and word list. Copy completion settings into Writing Tools, then disable standalone Writing Completions. |
| [Import & Capture](../workflows/import-inbox.md) combines **Import Inbox**, **Project Importer**, and **Loose Files**. | Update Import Inbox in place to keep its rules and history. Disable the standalone tools if installed. Reapprove external folders and pin them again as needed. |
| [Tasks and Planning](../workflows/tasks.md#create-an-inline-kanban-board) includes **Kanban Boards** starting in 0.5.0. | Update Lode and enable the new planner before disabling the standalone board plugin. Existing Markdown board blocks and archives stay in place. |
| [Lode Images](../notes/attachments.md#edit-an-image-attachment) combines **Image Grids** and **Image Optimizer**. | Existing image-grid blocks still work. Disable the separate optimizer if you installed it locally. |

## Writing, research, and reading

| Plugin | What’s new |
| --- | --- |
| [Lode AI](../settings/plugins.md#use-lode-ai) | Follow citations to note passages, PDF pages, or transcript cues. Reuse Markdown procedures from `AI Workflows`, review a rewrite inline, or approve a batch of note edits with project undo. Start chats with no note context if you prefer. Local MCP adds folder-scoped search, citations, reusable prompts, and optional edits you approve. |
| [Lode Writing Tools](../settings/plugins.md#use-lode-writing-tools) | Offline spelling, word and phrase completion, and Markdown snippets in one package. Review Japanese kana and Mandarin pinyin before inserting them. Optional local Mishkal adds Arabic readings; eSpeak NG adds IPA and playback on compatible desktop builds. |
| [Code Block Navigation](../settings/keyboard-shortcuts.md#enable-vim-style-editing) | Adds syntax-aware Vim motions, a code outline, and folding. New display settings hide breadcrumbs or fold controls independently. |
| [Linked Glossaries](../settings/plugins.md#link-glossary-terms-automatically) | Link the first eligible mention of a glossary term in Reading view, with a separate option for Project Publish. Hide definition buttons independently in Live Preview or Reading view. |
| [Zotero Citations](../settings/plugins.md#downloadable-official-plugins) | Turn off automatic citation suggestions and use Ctrl+Space to request them manually. |
| [Flashcard Review](../workflows/flashcards.md) | Set a daily time budget, undo the last rating, choose review order, or hide next-review intervals on the rating buttons. |
| [Auto-scroll Reading](../settings/plugins.md#downloadable-official-plugins) | Start sessions paused, choose whether manual scrolling pauses playback, and restart from the top at the end of a note. |
| [Ebook Reader](../notes/attachments.md#read-epub-books) | New desktop reader for DRM-free EPUBs with a chapter filter, saved position, and passage links. Compatible builds can search passages and browse a read-only Calibre library before copying a book into the project. |
| [Document Preview](../notes/attachments.md#preview-word-documents-and-edit-text-files) | New desktop plugin for offline, formatted, read-only RTF previews, with default zoom and page-width settings. Word `.docx` previews are built into Lode. |
| [Audio Transcription](../workflows/audio-transcription.md) | New desktop Whisper plugin. Transcribe offline after setup, seek to a cue, or correct its text without changing its timestamp. |

## Plans, notes, and visual work

| Plugin | What’s new |
| --- | --- |
| [Tasks and Planning](../workflows/tasks.md) | Drag a date between days in the calendar. Edit priority, due date, or assignee on a Kanban card, and set lane order without moving text in the note. Add inline boards and a contact or project timeline to a Base. |
| [Visual Workspace](../workflows/visual-workspace.md) | Pair a local graph with an editor, bookmark graph views, show unresolved links, and retrace a branch of your reading session. Display notes and play media on Canvas cards, turn text cards into notes, arrange or copy connected cards, and export a board as PNG. |
| [Bases Map](../notes/properties-and-bases.md#plot-places-on-a-map) | Set an initial map center and zoom, or open the Places list automatically. |
| [Offline Charts](../workflows/charts.md) | Set the default chart type and choose whether chart setup prefers a local CSV or TSV file. |
| [IronCalc Spreadsheets](../notes/attachments.md#preview-a-spreadsheet) | Set grid page size and what Enter does after applying a cell edit. |
| [Excalidraw](../settings/plugins.md#downloadable-official-plugins) | Autosave `.excalidraw.md` drawing notes in place and preserve the surrounding Markdown. Set the autosave delay and choose the default for including editable data in PNG exports. |
| [Lode Images](../notes/attachments.md#edit-an-image-attachment) | Create and reorder responsive Markdown image grids. Crop, rotate, resize, redact, convert, or compress local attachments without uploading them. |
| [Runbooks](../settings/plugins.md#track-note-reviews-with-runbooks) | Set a review interval, mark a note reviewed, and find overdue notes in a Base. Choose how checked steps and progress counts display. |
| [Recipe Cards](../settings/plugins.md#downloadable-official-plugins) | Choose how many servings each click adds or removes and how scaled quantities are rounded. |
| [Project Review](../settings/plugins.md#review-a-project-offline) | New desktop queue for broken links, overdue tasks, and suggested links. Open each source or dismiss the finding without editing the note. |
| [Meeting Notes](../settings/plugins.md#create-notes-from-calendar-exports) | New desktop tool for turning events from local iCalendar exports into Markdown notes and reopening them later. |

## Git, publishing, and imports

| Plugin | What’s new |
| --- | --- |
| [Project Git](../workflows/git.md) | Preview a note restore, compare two revisions, preview a first publish or outgoing push, and see the last successful sync, pushed commit, and checked remote commit. Set the default panel and diff wrapping. |
| [Project Terminal](../settings/plugins.md#project-terminal) | Open a shell in the current note’s folder or a selected folder. Compatible builds let you set font size, scrollback, and cursor blink for new sessions. |
| [Project Publish](../import-export/publish.md) | Publish translated notes with language-specific links. Add reusable sidebars and redirects for old URLs. Optionally show automatic glossary links and stale-note review banners. |
| [Pandoc Export](../import-export/export.md#convert-an-existing-ebook) | Convert DRM-free EPUB or FictionBook documents locally. Choose a default note export format and reuse saved format options from quick export commands. |
| [Import & Capture](../workflows/import-inbox.md) | Watch a desktop folder such as Downloads, browse and copy files from external folders, and preview imports from other note apps. Retry Markdown deliveries with a stable record ID, and filter or sort the review queue. |
| [Reading Highlight Sync](../workflows/reading-highlights.md) | Choose how often to scan KOReader exports and limit scanning to JSON files with a matching filename prefix. |

## Built into Lode

- [Daily Notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note) adds a dockable journal calendar and a daily note feed.
- [Note Relationships](../notes/links.md#navigate-note-relationships) adds an editable graph for a note’s relationships. Connect an existing note or create a linked child from the graph.
- [Plugin settings](../settings/plugins.md#manage-installs-and-updates) now search official and community settings, accept packages up to 10 MiB, and show available performance entries in the session logs.
