# Lode

## Downloads

[![Download Lode for Windows](docs/readme/download-windows.svg)](https://lodenotes.com/download/#download:~:text=Windows%20x64)
[![Download Lode for Linux (beta)](docs/readme/download-linux.svg)](https://lodenotes.com/download/#download:~:text=Linux%20x64)
[![Download Lode for macOS (preview)](docs/readme/download-macos.svg)](https://lodenotes.com/download/#download:~:text=macOS)
[![Download Lode for Android (beta)](docs/readme/download-android.svg)](https://lodenotes.com/download/#download:~:text=Android)

[All downloads](https://lodenotes.com/download/) · [iPhone simulator preview](https://docs.lodenotes.com/start/install/#macos-and-iphone) · [Installation guide](https://docs.lodenotes.com/start/install/) · [Release notes and checksums](https://github.com/lode-notes/lode/releases)

## Your notes, connected and available offline

Lode is a free, open-source Markdown app for building a personal knowledge base. Keep research, journals, and project notes in one place, then connect ideas with links and backlinks and find them again with project-wide search.

- **Keep your notes private.** Projects are ordinary folders of Markdown files and attachments stored on your device. You can open an existing Obsidian vault or start with a new folder.
- **Work offline.** Writing, linking, and search work without an internet connection or an account. Sync is optional.
- **Choose when to use AI.** Lode runs without AI by default. The official Lode AI plugin adds chat grounded in your notes, citations, and proposed edits you can review. Connect a local model through Ollama or LM Studio, or choose a hosted provider.

**[Lode website](https://lodenotes.com/)** · **[Documentation](https://docs.lodenotes.com/)** · [Quick start guide](https://docs.lodenotes.com/start/quick-start/) · [Open an Obsidian vault](https://docs.lodenotes.com/start/obsidian/)

## Plugins

Add task planning, visual canvases, spaced repetition, AI, and more as your workflow grows. Browse **Settings → Official plugins** or **Settings → Community plugins** in Lode to install what you need.

| Tasks and Planning | Visual Workspace |
| --- | --- |
| [![Markdown tasks grouped by status on a Kanban board](docs/readme/tasks.webp)](https://docs.lodenotes.com/workflows/tasks/) | [![A visual canvas connecting research notes and cards](docs/readme/canvas.webp)](https://docs.lodenotes.com/workflows/visual-workspace/) |

**[Browse the full plugin catalog](https://docs.lodenotes.com/plugins/)** · [Install and manage plugins](https://docs.lodenotes.com/settings/plugins/)

![Lode in Graphite Dark showing a Live Preview note with colored text, a table, a small-caps citation in a footnote, and a nested heading outline](docs/readme/workspace.webp)

## Quick start

1. Open **Sample project** to try the editor, or choose **Open project** on desktop and select a folder of notes.
2. Create a note in **Files**. Type `[[Another note]]` to link to an existing note or create it.
3. Open **Project Search** to find text across notes and attachments.

## What’s new

[Lode v1.6.1](https://github.com/lode-notes/lode/releases/tag/v1.6.1) expands offline translations for the editor, search, backups, and workspace across 19 non-English interface languages. See [what’s in development](docs/site/src/content/docs/start/whats-new.md#in-development-after-lode-v161) for mobile Quick Capture, automatic table paste, Windows updates, and Lode Sync improvements. [Official plugin updates](docs/site/src/content/docs/start/plugin-updates.md) and [Web Clipper updates](docs/site/src/content/docs/import-export/web-clipper.md) follow their own release schedules.

## Features

<details>
<summary>See the full feature list</summary>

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
- **Local recovery.** Restore drafts, deleted files, and scheduled note snapshots. Compare notes and revisions side by side, review conflicts from external edits, and recover files from Lode Trash. [File Recovery](docs/site/src/content/docs/notes/file-recovery.md) · [Project ZIP backups](docs/site/src/content/docs/notes/file-recovery.md#back-up-a-project-as-dated-zips)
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

</details>

## Get help

**Browse the docs:** [Quick start](https://docs.lodenotes.com/start/quick-start/) · [Open an Obsidian vault](https://docs.lodenotes.com/start/obsidian/) · [More guides and search](https://docs.lodenotes.com/)

**Ask an AI assistant:** Replace the bracketed text and paste this into your assistant. If it already has access to this repository, you can point it to the [Markdown docs](docs/site/src/content/docs/) instead.

```text
Use the official Lode documentation at https://docs.lodenotes.com/ to answer:
[Your question, plus your platform and Lode version if relevant]
Link to the pages you used. If the docs don't answer the question, say so.
```

## Build from source

Lode uses Svelte 5, TypeScript, and CodeMirror 6 for the editor and interface, with Tauri 2 and Rust for native integration.

Install Node.js 22.13+, Rust 1.93+, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. See the [platform compatibility guide](docs/platform-compatibility.md) for supported builds.

```sh
git clone --branch v1.6.1 https://github.com/lode-notes/lode.git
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

### Develop plugins

- Follow the [plugin authoring guide](https://docs.lodenotes.com/settings/build-a-plugin/) with the [TypeScript starter](templates/github-plugin/README.md) and [Plugin SDK](packages/plugin-sdk/README.md). See the [API compatibility matrix](docs/site/src/content/docs/settings/plugin-compatibility.md) for supported hooks and platforms or the [Obsidian plugin migration guide](docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) for source ports.
- Current packages declare Plugin API v15 and list their capabilities in `manifest.json`. Plugins are enabled per project with approved grants. The SDK supports sandboxed QuickJS hooks and trusted WebView extensions. Packages must opt in to mobile support.
- Find source and release catalogs in the [official plugins repository](https://github.com/lode-notes/official-plugins). The [community plugins repository](https://github.com/lode-notes/community-plugins) indexes third-party releases.

## Releasing Lode

When asked to publish the next Lode app release, release automation and AI agents must also check the official plugins repository for pending, release-ready plugin changes. Compare each changed package with its published catalog entry. Bump each pending plugin's version at release time, follow the official plugin release workflow, and verify the uploaded package and catalog entry. Ship host-dependent plugin updates alongside the compatible app release. Keep a blocked plugin listed as pending and report what it still needs.

### Keep release builds efficient

1. Finish implementation on `main` and run the narrowest check for each changed feature. For a failing CI test, inspect its error and reproduce that test before starting another platform build.
2. Bump the app version once across the npm, Cargo, and Tauri manifests and lockfiles. Run `cargo metadata --locked --no-deps --format-version 1 --manifest-path src-tauri/Cargo.toml` and `npm run i18n:check` before committing. Wrap user-facing app text in `t(...)` and fill missing translations through Google Translate.
3. Push the candidate to `main` once. Windows, Linux, Android, and macOS preview jobs run there. Read their results before creating the release tag. Documentation-only pushes skip those package jobs.
4. Tag the final candidate once and create its draft release. The tag starts the iOS simulator build. Windows and macOS preview jobs run on branches, which avoids rebuilding them just because the tag was pushed.
5. Stage signed desktop updates through **Linux and Android packages** with `draft_tag` and `include_macos`. Dispatch this once for the final tag. These signed packages have a different build configuration from development previews. Follow the [signed update procedure](docs/release-builds.md#signed-desktop-updates).
6. Wait for the selected jobs, inspect failures, and rerun failed jobs from the same run when the source is unchanged. Download successful artifacts from that exact commit for attachment. Publish the draft after its required assets and signatures are attached, then let the release workflows generate the remaining packages and download guide.

The iOS simulator workflow cross-compiles its ARM64 simulator app on an Intel macOS runner to avoid the Apple silicon runner capacity queue. Check the job annotations when a queued job is cancelled before it starts.

Keep the release tag fixed while its jobs run. A source correction requires a new candidate and fresh artifacts for the affected platforms. Record the commit and workflow run IDs so results from different candidates stay identifiable. Keep build caches through release verification and remove rebuildable local outputs after publication.

**Included in Lode v1.6.2:** Project Git, including desktop clone, first publish, recovery, and backup status. Follow the [app release guide](docs/release-builds.md) and the [official plugin release guide](https://github.com/lode-notes/official-plugins#release-a-plugin).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed. See the [download artwork credits](docs/readme/download-artwork.md) for the platform logos.
