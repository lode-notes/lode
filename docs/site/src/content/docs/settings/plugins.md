---
title: Official and community plugins
description: Configure built-in tools, browse plugin catalogs, or install a plugin from a file.
sidebar:
  label: Official and community plugins
---

Lode’s built-in commands are available from the command palette. Daily, weekly, monthly, and yearly note commands are grouped under **Journal**. To assign keys, open [Keyboard shortcuts](keyboard-shortcuts.md#change-a-binding).

[Browse the plugin catalog](../plugins.mdx) for current releases, descriptions, and publisher links.

## Built-in settings

Open **Settings → Official plugins** and select a built-in tool’s card to open its settings. The Daily Notes and Note Relationships preferences apply to the open project in this Lode installation. You can use the tools directly from the command palette.

| Tool | Settings |
| --- | --- |
| Daily Notes | Choose a folder, filename pattern, and template path for each journal period. Leave a folder blank to use the project root. Daily patterns use `{year}`, `{month}`, and `{day}`. Weekly patterns use the ISO `{year}` and `{week}`. Monthly patterns use `{year}` and `{month}`, and yearly patterns use `{year}`. Include each placeholder once and leave off `.md`. An empty template path uses Lode’s standard template lookup. |
| Note Relationships | Add project-specific property names for parents, children, previous notes, next notes, and peers. Links using `up`, `down`, `prev`, `next`, and `same` remain valid. |

Dictionary & Thesaurus settings apply to the app profile and include the Lookup tab and offline dictionary library.

## Downloadable official plugins

Open **Settings → Official plugins** and select **Refresh catalog** to see releases from the [official catalog](https://github.com/lode-notes/official-plugins/blob/main/catalog.json). These packages use Plugin API v15. Some downloads also need the app integration noted below. When you install with a project open, the confirmation lets you enable the plugin for that project. Choose **Settings** in the same pane when the plugin offers configuration.

The downloadable Project Git and Pandoc Export packages require Lode 1.4.2 or later to load their native helpers. Features such as automatic Git sync, live browser publishing previews, and in-place attachment saving need builds with the corresponding host integration. See [what’s new since v1.4.4](../start/whats-new.md).

| Plugin | Where to use it | Package requirements |
| --- | --- | --- |
| [Linked Glossaries](https://github.com/lode-notes/official-plugins/tree/main/lode-glossaries) | Click the information button beside a glossary term in Live Preview or Reading view on desktop. Definitions come from the linked Markdown note and work offline. | Desktop |
| [Bases Map](../notes/properties-and-bases.md#plot-places-on-a-map) | Choose **Map** and configure the coordinate and marker properties in a desktop Base view. | Desktop |
| [Lode AI](#use-lode-ai) | Ask a model about note context, draft Markdown, or review a proposed rewrite. Compatible development builds also support [local MCP sharing](#connect-external-mcp-tools). | Desktop |
| [Code Block Navigation](keyboard-shortcuts.md#enable-vim-style-editing) | Navigate functions, syntax blocks, and Markdown sections offline with Vim motions, an outline, and breadcrumbs. | Compatible desktop development build and plugin package |
| [Tasks and Planning](../workflows/tasks.md) | Open the planner, calendar, agenda, or Kanban. Edit existing Markdown Kanban boards. | Desktop and mobile |
| [Flashcard Review](../workflows/flashcards.md) | Review Markdown flashcards offline. Set daily limits and the scheduling preset in the plugin’s settings. | Desktop and mobile |
| [Offline Charts](../workflows/charts.md) | Create bar, line, and scatter charts from Markdown tables and project CSV or TSV files. | Desktop and mobile |
| [Audio Transcription](../workflows/audio-transcription.md) | Transcribe recordings locally with Whisper, save searchable WebVTT files, and follow cues during playback. | Desktop; one-time Whisper download after installation. Check the guide for package availability. |
| [Project Git](../workflows/git.md) | Review diffs, stage files, commit, and schedule free backups of commits to your Git remote. | Desktop with Git installed and [Lode's Project Git integration](https://github.com/lode-notes/official-plugins/tree/main/lode-project-git) |
| [Visual Workspace](../workflows/visual-workspace.md) | Open graphs, group notes by property, and create, edit, and embed JSON Canvas files. | Desktop or mobile with [Lode's Visual Workspace integration](https://github.com/lode-notes/official-plugins/tree/main/lode-visual-workspace) |
| [Project Publish](../import-export/publish.md) | Export a searchable website, save reusable export profiles, and preview changes live in a desktop browser on supported builds. | Desktop or mobile with [Lode's official export integration](https://github.com/lode-notes/official-plugins/tree/main/lode-project-publish) |
| [Pandoc Export](../import-export/export.md#export-to-word-and-other-formats-with-pandoc) | Export notes to Word, EPUB, PowerPoint, and other formats using a local Pandoc installation. | Desktop with Pandoc installed and [Lode's official export integration](https://github.com/lode-notes/official-plugins/tree/main/lode-pandoc-export) |
| [Import & Capture](../workflows/import-inbox.md) | Watch a folder for Markdown conversion, preview note exports before importing, or browse and copy external files on desktop. | Desktop and mobile |
| [Reading Highlight Sync](../workflows/reading-highlights.md) | Import KOReader JSON exports. Set the watched folder, pause sync, and choose a destination for new notes in the plugin settings. | Desktop and mobile |
| [Zotero Citations](https://github.com/lode-notes/official-plugins/tree/main/lode-zotero) | On desktop, set **Zotero library path** in the plugin settings, then insert citations or use the bibliography export commands. | Desktop |
| [IronCalc Spreadsheets](../notes/attachments.md#preview-a-spreadsheet) | Edit `.xlsx`, `.csv`, and `.tsv` offline. | Desktop |
| [Lode Images](https://github.com/lode-notes/official-plugins/tree/main/lode-image-grids) | Create and reorder Markdown image grids. Crop, rotate, resize, redact, convert, and compress image attachments offline. | Desktop with Plugin API 15 |
| [Excalidraw](https://github.com/lode-notes/official-plugins/tree/main/lode-excalidraw) | Create and embed drawings, open Obsidian drawing notes, and export regular or transparent PNGs. | Desktop |
| [Recipe Cards](https://github.com/lode-notes/official-plugins/tree/main/lode-recipes) | Render recipes from Markdown and scale quantities in preview. | Desktop |
| [Lode Writing Tools](https://github.com/lode-notes/official-plugins/tree/main/lode-spell-check) | Check spelling with offline dictionaries and a personal word list, complete words and project terms, and expand Markdown snippets. | Desktop |
| [Auto-scroll Reading](https://github.com/lode-notes/official-plugins/tree/main/lode-auto-scroll-reading) | Scroll rendered notes at a chosen pace and mirror text for a teleprompter. | Desktop and mobile |

## Use Lode AI

Install or update **Lode AI** from **Settings → Official plugins**. Open the plugin’s **Settings** and choose a provider. You can configure it before opening a project. Save the provider's API key if required. For hosted Hugging Face inference, use a token with Inference Providers access. For another OpenAI-compatible service, choose **Custom API** and enter its HTTPS URL and token if required.

To run a model on your computer, choose **Local server** and start Ollama, LM Studio, or another OpenAI-compatible runtime. With Ollama running, choose **Import GGUF file…** for your own single-file model or **Use a Hugging Face link** to download a compatible GGUF repository into Ollama. Use **Test connection** to send a short prompt without project notes. Windows saves keys in Credential Manager. On Linux and macOS, keys last for the app session.

Choose **Load models** to fetch model IDs from the provider. Pick a model from **Available models** to fill and save its ID. If the provider returns one model and the **Model ID** field is empty, Lode fills it in automatically. You can also enter an ID manually. For Hugging Face, you can paste a model page URL.

Enable Lode AI for your project, approve AI and trusted app access, then run **Ask AI…**.

1. Choose **No notes**, **Selection**, **One note**, **Selected notes**, or **Project search excerpts**. Run **Preview context** to see the Markdown before sending it. The limit is five chosen notes or five excerpts and 48 KiB of context.
2. Type a question of up to 8 KiB. In current builds, type `/` to choose a prompt, or `@` on a new line to choose notes. Use **Save question as prompt** to reuse the text.
3. Send the request. The chosen endpoint receives your question, previewed context, and recent turns shown in the dialog. **New chat** clears the conversation before you switch providers.

Use **Copy**, **Insert at cursor**, **Save response as note**, or **Save conversation as note**. For a selection rewrite in current builds, choose **Review replacement**, compare the original and proposed Markdown, then choose **Replace selection** or **Keep original**. **Ask a side question** uses the current context and recent turns. **Return to conversation** discards the side exchange from the chat.

With a compatible Lode AI package and desktop build, right-click a folder in **Files** and choose **Ask AI about this folder…**. Use **Find notes** to narrow the context, then **Review notes** to preview excerpts from up to five notes in that folder and its subfolders. **Save response as note** puts the response in that folder.

### Connect external MCP tools

With an updated desktop build and Lode AI package, open a local project and enable Lode AI with trusted app access. Go to **Settings → Official plugins → Installed → Lode AI → Settings → Local MCP sharing**. Choose a folder and start sharing. Use **Test connection** to check the local endpoint, then **Copy client configuration** to add Lode to your client's private settings. Start the connection in your client and approve it in Lode. Sharing works without a model provider.

To keep a client configured across sharing sessions, click **Remember** next to the connected client. Copy the remembered configuration and replace that client's Lode entry. Start sharing the approved folder with matching proposal and PDF permissions when you want to reconnect. Use **Revoke access** in **Remembered clients** to invalidate its configuration.

Sharing starts with read-only access to saved notes in the selected folder. Clients can browse saved notes, follow indexed backlinks, and find excerpts with heading citations. Enable **Include local semantic search** and select an installed Ollama embedding model to combine keyword and semantic results. Lode builds embeddings in the background and updates the index as saved notes change.

Use `query_properties` and `query_tasks` to filter by owner, project, status, or an inclusive date range. Use `what_changed` to review updated notes with citations to decision and commitment sections and checkbox tasks. Follow `nextCursor` with the same filters. After the final page of a complete change review, save its `checkpoint` for the next run.

`search_attachments` finds imported highlights with Markdown citations and page labels. Enable **Include PDF attachments** to search the text layer of scoped PDFs and open citations at the matching page.

Enable **Allow draft proposals** to receive new notes and template-aware daily note requests. Also enable **Allow edits to existing notes** to review task completion changes and batches of up to eight notes. Each note in a batch can have one replacement. Select the edits you want and apply them together. **Undo latest MCP batch** uses the project's undo history and checks the saved text before restoring it. Pending proposals expire when their client disconnects or sharing ends.

See the [Lode AI plugin guide](https://github.com/lode-notes/official-plugins/tree/code-block-navigation/lode-ai#connect-external-mcp-tools) for client-specific configuration and the full tool and workflow reference.

## Project Terminal

Project Terminal is in development for Windows, Linux, and macOS. It opens a shell in your project folder.

Once released, install it from **Settings → Official plugins**. Enable it for the project, then run **Open Project Terminal** from the command palette. [Follow development on GitHub](https://github.com/lode-notes/official-plugins/pull/1).

Run **Open Terminal Here** from the command palette to start in the current note’s folder. In Files, right-click a note or folder and choose **Open Terminal Here** to use that location. The same action is available from a note tab’s menu. **Open Project Terminal** still starts at the project root.

## Feature and plugin platform support

| Feature or plugin | Windows, Linux, and macOS | Android and iPhone |
| --- | --- | --- |
| [Daily Notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note) | Available | Available |
| [Clean Paste](../import-export/paste.md) | Available | Available; use system Paste |
| [Tasks and Planning](../workflows/tasks.md) | Available | Available |
| [Frontmatter Migrations](../notes/properties-and-bases.md#change-a-property-across-the-project) | Available | Available |
| [Inline Properties](../notes/properties-and-bases.md#edit-properties-in-a-note) | Available | Available |
| [Project Icons](appearance-and-layout.md#project-icons) | Available | Available; use the file actions menu |
| [Flashcard Review](../workflows/flashcards.md) | Available | Available |
| [Offline Charts](../workflows/charts.md) | Official download | Official download |
| [Visual Workspace](../workflows/visual-workspace.md) | Official download | Official download |
| [Note Relationships](../notes/links.md#navigate-note-relationships) | Available | Available |
| [Dictionary & Thesaurus](#look-up-definitions-and-synonyms) | Available | Available |
| [Import & Capture](../workflows/import-inbox.md) | Official download. Supports external folder browsing and watching. | Official download. Watches a folder inside the local project while Lode is active. |
| [Reading Highlight Sync](../workflows/reading-highlights.md) | Official download | Official download. Reads exports inside the local project while Lode is active. |
| [Project Publish](../import-export/publish.md) | Official download. Exports a folder. | Official download. Exports a ZIP. |
| [Pandoc Export](../import-export/export.md#export-to-word-and-other-formats-with-pandoc) | Official download. Requires Pandoc. | Unavailable |
| [Project Git](../workflows/git.md) | Official download. Requires Git on `PATH`. | Not available |
| Plugin packages | API v15, including trusted plugins | API v15 packages that declare mobile support |

## Look up definitions and synonyms

Open **Settings → Official plugins**, select **Dictionary & Thesaurus**, then choose **Enable**. Select a word in the editor or in Reading view and choose **Define** or **Find synonyms** from the right-click menu to see results in a popup. Run **Open lookup panel** to search in the note sidebar. The bundled Open English WordNet dictionary works offline.

On the **Dictionary & Thesaurus** details page, set **Right-click lookup results** to **Lookup sidebar** to send results directly to the sidebar. You can also show or hide the **Lookup** tab, install a WordNet WN-LMF `.xml` or `.xml.gz` file, or remove an imported dictionary. Extract other archive formats first. Switch dictionaries using the selector in the lookup panel.

In Reading view, select a term or phrase and choose **Look up on Wikipedia**. Lode sends the selected text to English Wikipedia over the internet and shows matching article summaries.

## Install and enable a community plugin

Install a `.lode-plugin` package of up to 10 MiB that declares Plugin API v15. On Android or iPhone, choose a release that declares mobile support.

1. Open **Settings → Community plugins** and turn on community plugins.
2. Select a catalog listing and choose **Install**, or choose **Install from file** and select a package.
3. With a project open, you can expand **Review permissions** and choose **Enable** or **Enable and trust** for a trusted release. Choose **Keep disabled** to keep the package installed for later. If you install without a project open, you can enable it from the plugin’s details after opening a project.

The access table uses the validated package, including offline installs. Each row shows grant scope or data passed to a hook, such as pasted Markdown. Trusted plugins can run with app-window privileges and require approval for each release. You can uncheck those privileges under **Project access** while keeping the plugin enabled.

Check the author and source before granting access. Lode does not vet community plugins.

### Manage installs and updates

Search by name, author, or keyword. Choose **All**, **Installed**, or **Not installed** to filter the cards, and use **Sort** to change their order. Select a card to open its details. **Back to plugins** returns to the same search and filters.

| Task | Where to go |
| --- | --- |
| Browse or pick a release | Select a card. Catalogs with multiple releases show a release picker in the details. |
| Review access, missing dependencies, or logs | **Project access** for the selected plugin or **Catalog tools → Plugin logs** |
| Change plugin preferences | **Settings** for the selected plugin |
| Update manually or automatically | Open **Catalog tools** and choose **Check for plugin updates** or **Automatically update catalog plugins**. |
| Revert or uninstall | **Switch to** the previous version or **Uninstall** in the selected plugin’s details |
| Temporarily disable downloaded plugins | Launch Lode with `--safe-mode`. |

Packages and settings are shared by the app profile. Grants are per project. Catalog installs can resolve providers across participating catalogs and the official catalog. File installs use installed providers. Grant each dependency access separately. Rollback skips the reverted release on background checks until a newer release arrives.

Commands for downloaded plugins appear in the palette under **Community plugins**. You can assign shortcuts where the command permits it. A shortcut still requires project access to run.

Review saved desktop mounts under **Project access → Saved external folders** for the selected plugin. Mounts and sensitive grants depend on the project and release. The [compatibility matrix](plugin-compatibility.md) lists which capabilities require desktop, mobile opt-in, or trusted access.

To make a plugin, start with [Build a plugin](build-a-plugin.md). Publish it from your own repository, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) for the community store.
