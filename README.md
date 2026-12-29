# Lode

Lode is an offline-first Markdown editor for Windows, Linux, macOS, Android, and iPhone. It uses Tauri 2 and Rust for native integration, with Svelte 5, TypeScript, and CodeMirror 6 for the interface and editor. A project is a folder of UTF-8 Markdown files and attachments. Editing, linking, and search work offline without an account.

**[Download Lode](https://lodenotes.com/download/)** · [ZIP backup and restore](#back-up-your-markdown-project-as-a-zip) · [Documentation](https://docs.lodenotes.com/) · [Plugins](#plugins) · [Features](#features) · [Get help](#get-help)

![Lode in Graphite Dark showing a Live Preview note with colored text, a table, a small-caps citation in a footnote, and a nested heading outline](docs/readme/workspace.webp)

## Quick start

1. Open **Sample project** to try the editor, or choose **Open project** on desktop and select a folder of notes.
2. Create a note in **Files**. Type `[[Another note]]` to link to an existing note or create it.
3. Open **Project Search** to find text across notes and attachments.

[Write your first note](docs/site/src/content/docs/start/quick-start.md) · [Open an Obsidian vault](docs/site/src/content/docs/start/obsidian.md)

## Back up your Markdown project as a ZIP

- **Export once:** Open your project. On desktop, press **Ctrl+K** (**⌘K** on Mac), run **Export project archive**, and save the `.zip` outside the project folder. On Android or iPhone, use **Settings → Backups → Export project ZIP**.
- **Schedule backups on desktop (Lode 1.6+):** Open **Settings → Backups → Project ZIP backups → Choose backup folder…**. The first ZIP starts immediately. By default, Lode backs up daily while it’s running and keeps seven verified copies. Leave **Include attachments** on to keep local images, PDFs, and other files, or turn it off for Markdown-only backups.
- **Restore a ZIP:** On desktop, choose **Settings → Backups → Restore from ZIP…**. Preview the contents and choose **Restore to a new folder…**. On mobile, open **Projects → Import ZIP**.

ZIP backups are free and work offline without an account. Use **Export settings** separately to save your app profile. [Backup and restore guide](docs/site/src/content/docs/notes/file-recovery.md#back-up-a-project-as-dated-zips)

## Get help

For common questions about using Lode, try Copilot Chat from this repository on GitHub. Sign in and open the Copilot icon at the top of the repository page. 

> How do I open an existing Obsidian vault in Lode? Use the guides in `docs/site/src/content/docs/` and link to the pages that support your answer.

You can also browse the [Lode documentation](https://docs.lodenotes.com/).

## New in Lode v1.6.0

- **Markdown editing.** Edit highlighted code and preview TeX equations in Live Preview, export Mermaid diagrams, use formatting shortcuts, and copy or paste Markdown table ranges.
- **Search and navigation.** Search across local projects on desktop, keep live searches in tabs, reuse named queries, and review find-and-replace with regex and path filters.
- **Writing and capture.** Remember folds, focus on a sentence or paragraph, read notes in sliding panels or feeds, and pin Quick Capture above other apps on desktop.
- **Files and attachments.** Preview Word, PDF, and text files outside a project, organize folders with manual sorting and `lode.ignore`, and find large files in Attachment Gallery.
- **Local backups.** Schedule desktop project ZIPs, restore to a new folder, and keep selected preferences in a portable `.lode` file.

[v1.6.0 downloads](https://github.com/lode-notes/lode/releases/tag/v1.6.0) · [All v1.6.0 core changes](docs/site/src/content/docs/start/in-development.md) · [Official plugin updates](docs/site/src/content/docs/start/plugin-updates.md)

**Unreleased:** More of Lode appears in your chosen interface language, including project ZIP backups, editor and file controls, and messages from search, mobile ZIP import, and Project Terminal. [Translation changes since v1.6.0](docs/site/src/content/docs/start/whats-new.md#unreleased-interface-translations)

## Plugins

- [Official plugins repository](https://github.com/lode-notes/official-plugins) contains the source and release catalogs for Lode-maintained packages. Install them from **Settings → Official plugins**. New official releases appear in the Lode 1.6.0+ catalog; older builds keep their compatible listings.
- [Community plugins repository](https://github.com/lode-notes/community-plugins) indexes third-party releases published in their authors’ repositories. Use **Settings → Community plugins** to browse the catalog or install a `.lode-plugin` file directly.
- [Build a plugin](https://docs.lodenotes.com/settings/build-a-plugin/) walks through creating, testing, packaging, and publishing a plugin with the [TypeScript starter](templates/github-plugin/README.md) and [Plugin SDK](packages/plugin-sdk/README.md). See the [API compatibility matrix](docs/site/src/content/docs/settings/plugin-compatibility.md) for supported hooks and platform requirements or the [Obsidian plugin migration guide](docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) for source ports.

Current packages declare Plugin API v15 and list their capabilities in `manifest.json`. Enable plugins per project and approve the grants they use. The SDK supports sandboxed QuickJS hooks and trusted WebView extensions. Mobile packages must explicitly opt in to mobile support.

## New in v1.5.1

- **Offline mode and remote media controls.** Pause Lode’s network activity while continuing to edit and search local Markdown. External media embeds are opt-in. [Network settings](docs/site/src/content/docs/settings/general.md#offline-mode-and-remote-media)
- **Multilingual interface.** Choose from English, Arabic with a right-to-left layout, and 18 other interface languages. Windows setup can set the initial language for a fresh profile. [Interface language](docs/site/src/content/docs/settings/general.md#interface-language)
- **Markdown note creation.** New folders can start with a matching folder note. Set default YAML properties, add frontmatter to a blank note, or save a new template from the note picker. [Templates and journals](docs/site/src/content/docs/notes/templates-and-journal.md)
- **Vim editing and community themes.** Use mode-specific mappings and optional system clipboard integration. Browse color themes and approve full-interface themes separately. [Vim settings](docs/site/src/content/docs/settings/keyboard-shortcuts.md#enable-vim-style-editing) · [Appearance and layout](docs/site/src/content/docs/settings/appearance-and-layout.md)
- **Local MCP sharing.** Connect an approved desktop client to a selected folder through Lode AI. Start with read-only search and citations, then optionally review drafts and edits before they are applied. [Local MCP sharing](docs/site/src/content/docs/settings/plugins.md#connect-external-mcp-tools)

See the [v1.5.1 release notes](docs/site/src/content/docs/start/whats-new.md#lode-v151) for workspace changes and Linux packaging.

## Features

### Markdown editing and capture

- **Editor views.** Switch between CodeMirror Source, Live Preview, side-by-side or stacked Split, and Reading view. Editing views autosave to the same `.md` file. Use typewriter scrolling, desktop distraction-free mode, or adjustable reading width. [Editing guide](docs/site/src/content/docs/notes/editing.md)
- **Formatting and structure.** Use a formatting toolbar, slash commands, emoji insertion, collapsible callouts, fenced code blocks, inline and named footnotes, and a refreshable table of contents. Reorder heading sections from the outline and move, nest, or fold list branches with their children. [Markdown syntax and commands](docs/site/src/content/docs/notes/editing.md)
- **Tables, math, and diagrams.** Edit Markdown table cells in Live Preview, sort or transpose tables, repair malformed rows, and recalculate saved `TBLFM` formulas. Render TeX math offline and Mermaid diagrams after a one-time renderer download. [Editing tables](docs/site/src/content/docs/notes/editing.md#reorder-headings-and-edit-tables) · [On-demand engines](docs/on-demand-features.md)
- **Templates and journaling.** Set per-folder Markdown templates with fields, reuse supported Templater commands, and configure daily, weekly, monthly, and yearly notes. Quick Capture can append to a note or journal. Android also offers a home-screen widget. [Templates and Quick Capture](docs/site/src/content/docs/notes/templates-and-journal.md) · [Mobile shortcuts](docs/mobile.md#quick-capture-shortcuts)
- **Writing tools.** Lint and format Markdown with a review step for project-wide changes. Use text transforms, line sorting and deduplication, configurable timestamps, writing statistics, and the offline WordNet dictionary and thesaurus. [Editor commands](docs/site/src/content/docs/notes/editing.md#edit-text-headings-and-tasks-from-the-palette) · [Word lookup](docs/site/src/content/docs/settings/plugins.md#look-up-definitions-and-synonyms)

### Projects, navigation, and search

- **Local projects and Obsidian vaults.** Open an existing folder of notes and attachments directly. Bring over Obsidian note bookmarks from **Bookmarks → Import…**. Pin projects, use folder notes, and open projects or detach notes in separate desktop windows. Move, rename by pattern, or archive selected files after reviewing the changes. [Project files](docs/site/src/content/docs/start/projects.md) · [Obsidian compatibility](docs/site/src/content/docs/start/obsidian.md)
- **Links and references.** Use wikilinks, aliases, Markdown links, and transclusion of notes, headings, and blocks. Focus on a single linked block, inspect backlinks and outgoing links, or use Note Relationships to navigate parent, child, sibling, previous, and next notes. Cross-project links open the target in its own desktop window. [Links and relationships](docs/site/src/content/docs/notes/links.md)
- **Project Search.** Search Markdown, Canvas cards, PDF text, and `.srt` or `.vtt` transcripts locally. Optional OCR adds text from images and scanned PDFs. Combine phrases, regular expressions, exclusions, `OR`, line/block/section scopes, and filters such as `folder:`, `linksfrom:`, `tag:`, and `[status:Active]`. [Search syntax and indexing](docs/site/src/content/docs/notes/search.md)
- **Saved and embedded queries.** Bookmark notes or searches, find files and commands from the palette, and embed live results with `query` and `query-blocks` fences. Optional desktop semantic search ranks passages using a local Ollama embedding model. [Query embeds](docs/site/src/content/docs/notes/search.md#collect-matching-blocks-in-a-note) · [Semantic search](docs/site/src/content/docs/notes/search.md#search-by-meaning-with-a-local-model)
- **Reviewed project edits.** Preview folder- or project-wide find-and-replace, split or merge notes, and move selected Markdown between notes. Repair broken references, audit orphan notes, and review duplicate attachment consolidation. Supported project-wide changes can be undone or redone. [Project workflow](docs/user-guide.md#project-wide-changes) · [Attachment inspection](docs/site/src/content/docs/notes/attachments.md#find-missing-or-duplicate-attachments)

| Markdown Split view | Project Search and backlinks |
| --- | --- |
| [![Markdown source and rendered preview side by side](docs/readme/split-view.webp)](docs/readme/split-view.webp) | [![Project Search results and the Backlinks panel around a note](docs/readme/project-search.webp)](docs/readme/project-search.webp) |

### Properties and data views

- **YAML and tags.** Edit frontmatter and aliases, assign typed property schemas to tags, and rename or merge nested tags across the project. Preview batched property renames and type conversions. Inline controls in a rendered note can write values back to YAML. [Properties and tag schemas](docs/site/src/content/docs/notes/properties-and-bases.md)
- **Bases.** Open or embed `.base` files. Filter, sort, and group notes into editable tables, lists, galleries, and boards. Calculate derived columns and summaries, paste tab-separated values into editable cells, or drag cards to update properties. [Bases guide](docs/site/src/content/docs/notes/properties-and-bases.md#build-a-base)
- **Dataview.** Render `TABLE`, `LIST`, `TASK`, and `CALENDAR` queries against YAML and inline `field:: value` fields, with clauses such as `WHERE`, `GROUP BY`, and `SORT`. [Supported Dataview syntax](docs/site/src/content/docs/notes/properties-and-bases.md#read-a-dataview-query)

| Bases | JSON Canvas via Visual Workspace |
| --- | --- |
| [![A Bases table grouped by survey status with numeric column summaries](docs/readme/bases.webp)](docs/readme/bases.webp) | [![A JSON Canvas with linked cards for survey sites and measurements](docs/readme/canvas.webp)](docs/readme/canvas.webp) |

### Attachments, import, and export

- **Files and media.** Drop or paste files into the project, embed images and supported audio or video, and record audio where the WebView supports it. Browse a note’s linked attachments and create files from `Templates/Attachments`. Preview saved values in Excel `.xlsx` worksheets offline. [Attachment handling](docs/site/src/content/docs/notes/attachments.md)
- **PDF and OCR.** Read PDFs with bundled PDF.js, link to pages or highlighted text and regions, and convert PDFs to Markdown. Scanned documents can use downloadable Tesseract.js language packs or an installed Tesseract executable on desktop. [PDF import and OCR](docs/site/src/content/docs/import-export/pdf-and-ocr.md)
- **Clipboard and browser capture.** Clean Paste converts rich text and spreadsheet cells to Markdown, with a preview in Paste Lab. The Firefox and Chrome extension clips articles, selections, links, and highlights into Markdown with configurable templates and optional images. [Paste guide](docs/site/src/content/docs/import-export/paste.md) · [Lode Web Clipper](https://github.com/lode-notes/lode-web-clipper)
- **Native export.** Export rendered HTML, print or save to PDF where supported, or present a note as slides. [Print and export](docs/site/src/content/docs/import-export/export.md)

### Workspace, recovery, and sync

- **Workspaces.** Save open tabs, editor modes, pane layout, and per-pane Files and Outline sidebars. Customize themes, CSS snippets, typography, project icons, toolbars, keyboard shortcuts, and Vim-style editing. Bind named commands to saved searches, templates, workspaces, and plugin actions. [Appearance and layout](docs/site/src/content/docs/settings/appearance-and-layout.md) · [Keyboard shortcuts](docs/site/src/content/docs/settings/keyboard-shortcuts.md)
- **Local recovery.** Restore drafts, deleted files, and scheduled note snapshots. Compare notes and revisions side by side, review conflicts from external edits, and recover files from Lode Trash. [File Recovery](docs/site/src/content/docs/notes/file-recovery.md)
- **Project ZIP backups.** Export a local project, schedule dated backups on desktop, or restore to a separate folder. [ZIP backup and restore](#back-up-your-markdown-project-as-a-zip)
- **Lode Sync.** The optional paid service encrypts names, paths, and contents before upload. Windows and Linux sync selected notes and attachments two ways. Android queues offline Markdown creates, edits, renames, and deletions, preserves overlapping edits as recovered copies, and fetches attachments on demand. Version history, cloud ZIP export, and daily recovery copies are available. [Lode Sync guide](docs/site/src/content/docs/settings/sync.md)

### Downloadable official features

Install published packages in **Settings → Official plugins**. See the [plugin guide](docs/site/src/content/docs/settings/plugins.md#downloadable-official-plugins) for requirements and [plugin updates](docs/site/src/content/docs/start/plugin-updates.md) for features that need a newer package or app build.

- **Tasks and Planning** turns Markdown checkboxes into an agenda, calendar, and Kanban with dates, priorities, recurrence, dependencies, and live task dashboards. It also edits existing Markdown Kanban boards. [Tasks and Planning](docs/site/src/content/docs/workflows/tasks.md)
- **Flashcard Review** schedules offline spaced repetition from Markdown cards, with tag filters, daily limits, and schedule presets. [Flashcards](docs/site/src/content/docs/workflows/flashcards.md)
- **Visual Workspace** creates, edits, and embeds JSON Canvas `.canvas` files and offers project and local note graphs with query-based color groups, saved views, and YAML property boards. [Visual Workspace](docs/site/src/content/docs/workflows/visual-workspace.md)
- **Offline Charts** renders bar, line, and scatter charts from Markdown tables and project CSV or TSV files. **Bases Map** plots notes using coordinate properties on an offline world map. [Offline Charts](docs/site/src/content/docs/workflows/charts.md) · [Bases Map](docs/site/src/content/docs/notes/properties-and-bases.md#plot-places-on-a-map)
- **Audio Transcription** uses Whisper on your desktop to turn recordings into searchable, timestamped WebVTT files. After the one-time model and engine download, it runs offline without uploading audio or transcripts. [Setup and package availability](docs/site/src/content/docs/workflows/audio-transcription.md)
- **Import Inbox** queues file conversions, and **Project Importer** previews note exports and spreadsheets before import. The newer **Import & Capture** package combines these tools with a desktop folder browser. **Reading Highlight Sync** merges KOReader exports into Markdown. [Import & Capture](docs/site/src/content/docs/workflows/import-inbox.md) · [Reading Highlight Sync](docs/site/src/content/docs/workflows/reading-highlights.md)
- **Project Publish** exports a searchable static site with backlinks, reusable profiles, and frontmatter-based exclusions. Compatible desktop builds support live browser previews. **Pandoc Export** uses an installed desktop Pandoc to assemble notes and export Word, EPUB, PowerPoint, and other formats. [Project Publish](docs/site/src/content/docs/import-export/publish.md) · [Pandoc Export](docs/site/src/content/docs/import-export/export.md#export-to-word-and-other-formats-with-pandoc)
- **Project Git** reviews diffs and history, stages and commits offline, and resolves Markdown conflicts on compatible desktop builds with Git installed. Free scheduled backups push committed changes to a remote you choose while the project is open. [Project Git](docs/site/src/content/docs/workflows/git.md)
- **IronCalc Spreadsheets** edits XLSX, CSV, and TSV offline on desktop. **Excalidraw** creates and embeds drawings, opens Obsidian drawing notes, and exports PNGs. [IronCalc Spreadsheets](https://github.com/lode-notes/official-plugins/tree/main/lode-ironcalc-spreadsheets) · [Excalidraw](https://github.com/lode-notes/official-plugins/tree/main/lode-excalidraw)
- **Lode AI** previews note context, drafts Markdown, and lets you review proposed edits using a local Ollama or LM Studio server or a hosted provider. **Zotero Citations** autocompletes citation keys and exports Markdown or CSL JSON bibliographies. [Lode AI](docs/site/src/content/docs/settings/plugins.md#use-lode-ai) · [Zotero Citations](https://github.com/lode-notes/official-plugins/tree/main/lode-zotero)
- **Code Block Navigation** adds offline Vim motions, text objects, a code outline, and folding for supported Markdown code fences on compatible desktop development builds. [Vim settings](docs/site/src/content/docs/settings/keyboard-shortcuts.md#enable-vim-style-editing)
- **Linked Glossaries** looks up definitions from Markdown notes. **Lode Writing Tools** replaces Spell Check and includes completions, snippets, and pronunciation. **Auto-scroll Reading** has a teleprompter mode, and **Recipe Cards** scales ingredients. [Writing Tools](docs/site/src/content/docs/settings/plugins.md#use-lode-writing-tools) · [Official plugin catalog](https://github.com/lode-notes/official-plugins#readme)
- See the [full official plugin directory](docs/site/src/content/docs/settings/plugins.md#downloadable-official-plugins) for Project Terminal, Meeting Notes, Runbooks, Project Review, Ebook Reader, Document Preview, and more.

| Tasks and Planning | Flashcard Review |
| --- | --- |
| [![Markdown tasks grouped by status in the Kanban view](docs/readme/tasks.webp)](docs/readme/tasks.webp) | [![A flashcard with its answer revealed and recall rating buttons](docs/readme/flashcards.webp)](docs/readme/flashcards.webp) |

## Downloads

| Platform | Availability |
| --- | --- |
| Windows x64 | Installer and portable executable. Both require Edge WebView2. |
| Linux x86-64 and ARM64 (beta) | AppImage, Debian/Ubuntu `.deb`, Fedora `.rpm`, standalone Flatpak, and Nix flake. |
| Android 8.0+ (beta) | Signed APK for ARM64 and x86-64. |
| macOS 13.3+ (preview) | Use the signed, notarized universal DMG when listed. Apple silicon and Intel development ZIPs may also be available. |
| iPhone (preview) | Xcode Simulator build when listed. Contributors wanted for physical-device testing and distribution. |

See the [install guide](https://docs.lodenotes.com/start/install/) for setup and updates, [GitHub Releases](https://github.com/lode-notes/lode/releases) for checksums, and the [platform compatibility guide](docs/platform-compatibility.md) for requirements.

## Build from source

Install Node.js 22.13+, Rust 1.93+, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
git clone --branch v1.6.0 https://github.com/lode-notes/lode.git
cd lode
npm ci
npm run tauri -- dev
```

Use `npm run dev` for the editable browser sample.

### Run on Windows

Use Rust with the MSVC toolchain, Visual Studio C++ Build Tools, the Windows SDK, and Edge WebView2. Run the commands above to launch the desktop app. Use `npm run build:windows` for the installer and portable executable, or `npm run build:portable` for just the executable. See the [release build guide](docs/release-builds.md) for output paths.

### Run on Android or iPhone

See [mobile setup and builds](docs/mobile.md) for prerequisites, device workflows, and feature limits.

## Contributing

Every English string users can see in the interface must be wrapped at the point it is rendered with a literal `t('English text')` call so the translation extractor can find it. This includes buttons, labels, menus, tooltips, accessibility labels, status text, errors, and empty states. For changing values, use named placeholders, such as `t('Open {project}', { project })`. Don’t pass a variable as the message argument; keep user-authored note content, filenames, IDs, and third-party plugin text out of app translation calls. See the [localization guide](docs/localization.md) for catalog checks and translation updates.

- [Contributing guide](CONTRIBUTING.md) and [Windows smoke check](docs/user-guide.md#windows-smoke-check)
- [Theme authoring](docs/theme-authoring.md) and [documentation site](docs/site/README.md)

## Releasing Lode

When asked to publish the next Lode app release, release automation and AI agents must also check the official plugins repository for pending, release-ready plugin changes. Compare each changed package with its published catalog entry. Bump each pending plugin's version at release time, follow the official plugin release workflow, and verify the uploaded package and catalog entry. Ship host-dependent plugin updates alongside the compatible app release. Keep a blocked plugin listed as pending and report what it still needs.

**Pending for the next app release:** Project Git, including desktop clone, first publish, recovery, and backup status. Follow the [app release guide](docs/release-builds.md) and the [official plugin release guide](https://github.com/lode-notes/official-plugins#release-a-plugin).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.
