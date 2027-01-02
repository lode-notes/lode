---
title: Official and community plugins
description: Find Lode’s Markdown plugins for tables, EPUB reading, task planning, offline maps, browser editing, and more. Check compatibility and upgrade merged plugins.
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

Open **Settings → Official plugins**. If Lode is offline, choose **Turn off Offline mode**. Then choose **Load plugin catalog** to connect to GitHub and see releases compatible with your Lode version. For the latest official plugin updates, [upgrade to Lode 1.6.0 or later](../start/install.md#update-lode). Older builds load a catalog with compatible listings. These packages use Plugin API v15. When you install with a project open, the confirmation lets you enable the plugin for that project.

The downloadable Project Git and Pandoc Export packages require Lode 1.4.2 or later to load their native helpers. Some features also need a newer Lode build or plugin package. See [official plugin updates](../start/plugin-updates.md) for changes and mergers that may not be in the catalog yet.

| Plugin | Where to use it | Package requirements |
| --- | --- | --- |
| [Linked Glossaries](#link-glossary-terms-automatically) | Open definitions from linked Markdown notes or automatically link glossary terms in Reading view. | Desktop |
| [Advanced Tables](#advanced-tables) | Filter Markdown tables and save layouts, summaries, and styles. | Compatible desktop and mobile builds |
| [Lode AI](#use-lode-ai) | Ask a model about note context, draft Markdown, or review proposed edits. | Compatible desktop and mobile builds; model imports and [MCP](#connect-external-mcp-tools) require desktop |
| [Code Block Navigation](keyboard-shortcuts.md#enable-vim-style-editing) | Navigate functions, syntax blocks, and Markdown sections offline with Vim motions, an outline, and breadcrumbs. | Compatible desktop development build and plugin package |
| [Tasks and Planning](../workflows/tasks.md) | Use the planner, calendar, agenda, Kanban, runbooks, note reviews, and meeting notes. | Desktop and mobile; calendar integration requires desktop |
| [Flashcard Review](../workflows/flashcards.md) | Review Markdown flashcards offline. Set daily limits and the scheduling preset in the plugin’s settings. | Desktop and mobile |
| [Offline Charts](../workflows/charts.md) | Create bar, line, and scatter charts from Markdown tables and project CSV or TSV files. | Desktop and mobile |
| [Audio Transcription](../workflows/audio-transcription.md) | Transcribe recordings locally with Whisper, save searchable WebVTT files, and follow cues during playback. | Desktop; one-time Whisper download after installation. Check the guide for package availability. |
| [Project Git](../workflows/git.md) | Review diffs, stage files, commit, and schedule free backups of commits to your Git remote. | Desktop with Git installed and [Lode's Project Git integration](https://github.com/lode-notes/official-plugins/tree/main/lode-project-git) |
| [Visual Workspace](../workflows/visual-workspace.md) | Explore graphs, group notes by property, edit JSON Canvas boards, and plot Bases on an offline map. | Compatible desktop and mobile builds |
| [Project Publish](../import-export/publish.md) | Export a searchable website, save reusable export profiles, and preview changes live in a desktop browser on supported builds. | Desktop or mobile with [Lode's official export integration](https://github.com/lode-notes/official-plugins/tree/main/lode-project-publish) |
| [Pandoc Export](../import-export/export.md#export-to-word-and-other-formats-with-pandoc) | Export notes to Word, EPUB, PowerPoint, and other formats using a local Pandoc installation. | Desktop with Pandoc installed and [Lode's official export integration](https://github.com/lode-notes/official-plugins/tree/main/lode-pandoc-export) |
| [Import & Capture](../workflows/import-inbox.md) | Scan documents and business cards, watch files, import note exports, and [sync KOReader highlights](../workflows/reading-highlights.md). | Desktop and mobile; external folder browsing requires desktop |
| [Zotero Citations](https://github.com/lode-notes/official-plugins/tree/main/lode-zotero) | Set **Zotero library path** to insert citations or export a bibliography. Turn off **Suggest citations while typing** to request them only with Ctrl+Space. | Desktop |
| [IronCalc Spreadsheets](../notes/attachments.md#preview-a-spreadsheet) | Edit `.xlsx`, `.csv`, and `.tsv` offline. | Desktop |
| [Lode Images](https://github.com/lode-notes/official-plugins/tree/main/lode-image-grids) | Create image grids, edit images, mark up attachments, and organize PDF pages offline. | Desktop with Plugin API 15 |
| [Excalidraw](https://github.com/lode-notes/official-plugins/tree/main/lode-excalidraw) | Edit `.excalidraw.md` in place, set an autosave delay, or export PNGs with editable drawing data. | Desktop; in-place note saving requires 0.3.0 and note-edit access |
| [Recipe Cards](https://github.com/lode-notes/official-plugins/tree/main/lode-recipes) | Scale Markdown recipes. Choose how many servings each click adds and how quantities round. | Desktop |
| [Lode Writing Tools](#use-lode-writing-tools) | Check spelling, complete project terms, expand Markdown snippets, or review pronunciation. | Desktop |
| [Lode Reader](../notes/attachments.md#read-epub-books) | Read DRM-free EPUBs, link to passages, and auto-scroll rendered Markdown with optional teleprompter mirroring. | Compatible desktop and mobile builds; Calibre requires desktop |
| [Project Review](#review-a-project-offline) | See an edit heatmap, open task and attachment totals, broken links, overdue tasks, and suggested links. | Compatible desktop and mobile builds |
| [Encrypted Text](#encrypted-text) | Protect a selected passage offline and reveal it in a temporary dialog. | Compatible desktop and mobile builds |
| [Browser Editor](#browser-editor) | Edit a self-hosted Lode project in an installable browser app with offline Markdown access. | Separate server; optional desktop setup panel |
| [Note Remote](#note-remote) | Link one Markdown note to a GitHub file and review changes before syncing. | Compatible desktop builds and GitHub access |
| [Document Preview](../notes/search.md#search-inside-word-excel-and-powerpoint) | Preview formatted RTF attachments and search text inside Word, Excel, and PowerPoint offline. | Desktop. Office search requires Document Preview 0.2.0 and a compatible app build. |
| [Project Terminal](#project-terminal) | Open a shell in the project or in a folder. | Compatible desktop build |

## Upgrade merged plugins

Check the [published catalog](../plugins.mdx) before switching. If the replacement is unavailable for your build, keep using the compatible package. Once you enable the replacement, disable standalone copies to avoid duplicate commands.

| Former packages | Replacement |
| --- | --- |
| Ebook Reader and Auto-scroll Reading | Update Ebook Reader to **Lode Reader** 0.2.0 or later. Recheck language and playback preferences. |
| Bases Map | Update **Visual Workspace** to 0.7.0 or later for the Map layout. |
| Runbooks, Meeting Notes, and Kanban Boards | Use **Tasks and Planning** 0.6.0 or later for all three. Reapply settings and reconnect any calendars. |
| Import Inbox, Project Importer, Loose Files, and Reading Highlight Sync | Use **Import & Capture** 0.6.0 or later for all four. Reapprove external folders and background project writes. |
| Spell Check and Writing Completions | Update Spell Check to **Lode Writing Tools** and copy any custom completion settings. |
| Image Grids and Image Optimizer | Use **Lode Images**. Existing grid blocks continue to render. |

## Advanced Tables

On a compatible build, enable and trust **Advanced Tables** for the project. Open an ordinary Markdown table in Live Preview or Reading view and expand **Table** above it. Filter rows, pin rows or columns, and save a view with styles and summaries. Filters hide rows from the view without deleting them from the Markdown. See the [Advanced Tables guide](https://github.com/lode-notes/official-plugins/tree/main/lode-advanced-tables).

## Encrypted Text

Select a complete passage in Source or Live Preview and run **Encrypt or reveal selected text**. To reveal or edit it, put the cursor on the lock marker and run the same command. Keep the whole Markdown file, including HTML comments; moving the marker alone or stripping comments can prevent recovery. See the [Encrypted Text guide](https://github.com/lode-notes/official-plugins/tree/main/lode-encrypted-text).

## Browser Editor

Run the [Browser Editor server](https://github.com/lode-notes/official-plugins/tree/main/lode-browser-editor) separately from Lode and point it at an existing project. The browser app can be installed and can open and edit cached Markdown offline after setup. The optional desktop plugin provides setup directions and a server address; it does not host the project.

## Note Remote

Open a note and use [Note Remote](https://github.com/lode-notes/official-plugins/tree/main/lode-note-remote) to associate it with an existing file in a GitHub repository. Review incoming or outgoing changes before applying them. This works one note at a time; use [Project Git](../workflows/git.md) for repository-wide history and backups.

## Use Lode AI

Install or update **Lode AI** from **Settings → Official plugins**. Open the plugin’s **Settings** and choose a provider. You can configure it before opening a project. Save the provider's API key if required. For hosted Hugging Face inference, use a token with Inference Providers access. For another OpenAI-compatible service, choose **Custom API** and enter its HTTPS URL and token if required.

Lode AI 0.4.1 adds presets for DeepSeek, Moonshot AI (Kimi), Z.ai (GLM), and Mistral. Choose the provider, enter its own API key, and select or enter a model ID.

To run a model on your computer, choose **Local server** and start Ollama, LM Studio, or another OpenAI-compatible runtime. With Ollama running, choose **Import GGUF file…** for your own single-file model or **Use a Hugging Face link** to download a compatible GGUF repository into Ollama. Use **Test connection** to send a short prompt without project notes. Windows saves keys in Credential Manager. On Linux and macOS, keys last for the app session.

Choose **Load models** to fetch model IDs from the provider. Pick a model from **Available models** to fill and save its ID. If the provider returns one model and the **Model ID** field is empty, Lode fills it in automatically. You can also enter an ID manually. For Hugging Face, you can paste a model page URL.

Enable Lode AI for your project, approve AI and trusted app access, then run **Ask AI…**.

1. Choose **No notes**, **Selection**, **One note**, **Selected notes**, or **Project search excerpts**. Run **Preview context** to see the Markdown before sending it. The limit is five chosen notes or five excerpts and 48 KiB of context.
2. Type a question of up to 8 KiB. In current builds, type `/` to choose a prompt, or `@` on a new line to choose notes. Use **Save question as prompt** to reuse the text.
3. Send the request. The chosen endpoint receives your question, previewed context, and recent turns shown in the dialog. **New chat** clears the conversation before you switch providers.

Use **Copy**, **Insert at cursor**, **Save response as note**, or **Save conversation as note**. For a selection rewrite in current builds, choose **Review replacement**, compare the original and proposed Markdown, then choose **Replace selection** or **Keep original**. **Ask a side question** uses the current context and recent turns. **Return to conversation** discards the side exchange from the chat.

With a compatible Lode AI package and desktop build, right-click a folder in **Files** and choose **Ask AI about this folder…**. Use **Find notes** to narrow the context, then **Review notes** to preview excerpts from up to five notes in that folder and its subfolders. **Save response as note** puts the response in that folder.

### Reuse workflows and review edits

- Save instructions in a Markdown file directly inside `AI Workflows/` at the project root. In **Ask AI…**, type `/`, choose the workflow by filename, and review the loaded instructions and context before sending. The provider receives the steps in one request.
- For project-search answers, click a citation such as **[1]** to check the source. With PDF and transcript search enabled, citations can open a PDF at the quoted passage or seek local media to a transcript cue.
- Set **Replacement review → Inline in editor**, then choose **Review in editor** to see a proposed rewrite beside the original text. Choose **Accept** or **Discard**. Editing the note or moving the selection dismisses the proposal.
- To review a batch, allow **Edit notes and manage project files**, pick up to five **Selected notes**, preview context, and choose **Propose edits**. Compare the Markdown and apply only the proposals you select. Use **Undo last project change** to undo the batch together.
- Turn on **Start Ask AI without note context** to start general chats with **No notes** selected. Commands that specify a note keep that scope.

### Connect external MCP tools

With an updated desktop build and Lode AI package, open a local project and enable Lode AI with trusted app access. Go to **Settings → Official plugins → Installed → Lode AI → Settings → Local MCP sharing**. Choose a folder and start sharing. Use **Test connection** to check the local endpoint, then **Copy client configuration** to add Lode to your client's private settings. Start the connection in your client and approve it in Lode. Sharing works without a model provider.

To keep a client configured across sharing sessions, click **Remember** next to the connected client. Copy the remembered configuration and replace that client's Lode entry. Start sharing the approved folder with matching proposal and PDF permissions when you want to reconnect. Use **Revoke access** in **Remembered clients** to invalidate its configuration.

Sharing starts with read-only access to saved notes in the selected folder. Clients can browse saved notes, follow indexed backlinks, and find excerpts with heading citations. Enable **Include local semantic search** and select an installed Ollama embedding model to combine keyword and semantic results. Lode builds embeddings in the background and updates the index as saved notes change.

Use `query_properties` and `query_tasks` to filter by owner, project, status, or an inclusive date range. Use `what_changed` to review updated notes with citations to decision and commitment sections and checkbox tasks. Follow `nextCursor` with the same filters. After the final page of a complete change review, save its `checkpoint` for the next run.

`search_attachments` finds imported highlights with Markdown citations and page labels. Enable **Include PDF attachments** to search the text layer of scoped PDFs and open citations at the matching page.

Enable **Allow draft proposals** to receive new notes and template-aware daily note requests. Also enable **Allow edits to existing notes** to review task completion changes and batches of up to eight notes. Each note in a batch can have one replacement. Select the edits you want and apply them together. **Undo latest MCP batch** uses the project's undo history and checks the saved text before restoring it. Pending proposals expire when their client disconnects or sharing ends.

See the [Lode AI plugin guide](https://github.com/lode-notes/official-plugins/tree/main/lode-ai#connect-external-mcp-tools) for client-specific configuration and the full tool and workflow reference.

## Use Lode Writing Tools

In Source or Live Preview, choose a spelling dictionary and use **Ctrl+Space** for word, phrase, or snippet suggestions. Set **Dictionary note path** to a Markdown list of terms and snippets to reuse across notes. A line such as `- ;followup => - [ ] Follow up with` defines a snippet. Spell Check upgrades in place; copy standalone Writing Completions settings before disabling that plugin.

For Japanese and Mandarin text, choose **Suggest pronunciation**, check the kana or pinyin, then accept only the readings you want. Lode inserts [Markdown pronunciation annotations](../notes/editing.md#add-pronunciation-above-text). On compatible desktop builds, [install Mishkal](https://github.com/lode-notes/official-plugins/tree/main/lode-spell-check#arabic-with-mishkal) for Arabic readings or [install eSpeak NG](https://github.com/lode-notes/official-plugins/tree/main/lode-spell-check#phonetic-readings-and-playback-with-espeak-ng) for IPA and optional playback. Both engines run locally.

## Link glossary terms automatically

With Linked Glossaries 0.2.0 or later, add `glossary: true` to the frontmatter of a glossary note. Write each term as a heading followed by a definition paragraph. Enable **Automatically link glossary terms in Reading view** in the plugin settings. It links the first eligible mention of each term, skips code and existing links, and skips ambiguous terms. Set `glossary-links: false` on a note to opt out. Project Publish has a separate setting for website exports.

## Track note reviews with Runbooks

With **Tasks and Planning** enabled, add `review-interval: 30` and, if already reviewed, a `last-reviewed` date to a note’s YAML frontmatter. Choose **Mark reviewed** to record today’s date without changing the checklist. Copy [overdue-reviews.base](https://github.com/lode-notes/official-plugins/blob/main/lode-tasks-planning/overdue-reviews.base) into the project to list overdue and unreviewed notes.

## Review a project offline

On compatible desktop builds, run **Open project review**. Open a finding’s source to check the missing file link, overdue task, or suggested link. Suggestions use exact mentions of unique note titles. Choose **Dismiss** to hide a finding on this device or **Refresh findings** to scan again after editing. The plugin doesn’t change files.

## Create notes from calendar exports

On desktop with **Tasks and Planning** enabled, run **Open calendar for meeting notes**, select a local `.ics` file, and choose **Create or open meeting note** for an event. Choose a folder and which details to include in the plugin’s meeting settings. Re-export the calendar to see changes. Keep `calendar-event-key` in the note to reopen it after a move, rename, or rescheduled meeting.

## Project Terminal

Install **Project Terminal** from **Settings → Official plugins** on Windows, Linux, or macOS. Enable it for the project, then run **Open Project Terminal** from the command palette on a compatible Lode build. [Project Terminal on GitHub](https://github.com/lode-notes/official-plugins/tree/main/lode-terminal).

Run **Open Terminal Here** from the command palette to start in the current note’s folder. In Files, right-click a note or folder and choose **Open Terminal Here** to use that location. The same action is available from a note tab’s menu. **Open Project Terminal** still starts at the project root.

On builds with terminal display support, set font size, scrollback, and cursor blink in the plugin’s settings. Changes apply to the next session.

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
| [KOReader highlight sync](../workflows/reading-highlights.md) | Import & Capture | Import & Capture reads exports inside the local project while Lode is active. |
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
2. To download through Lode, choose **Turn off Offline mode** if needed, then choose **Load plugin catalog**. Select a listing and choose **Install**. To keep Lode offline, download a `.lode-plugin` release asset from the plugin’s GitHub Releases page in your browser. Choose **Install from file** in Lode and select the downloaded package. Plugins that require official catalog verification must be installed through the **Official plugins** catalog.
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
| Check for updates | In **Official plugins** or **Community plugins**, choose **Check for plugin updates**. Turn on **Automatically check for plugin updates** to check at startup and every six hours while Lode is visible and online. |
| Install updates | Review current and available versions across enabled catalogs. Choose **Update** beside a plugin or **Update all** for the whole list. Checks never install updates. You may need to approve project access again. |
| Update other plugins | For file installs, choose **Install from file** with the newer `.lode-plugin`. Bundled plugins update with Lode. |
| Revert or uninstall | **Switch to** the previous version or **Uninstall** in the selected plugin’s details |
| Temporarily disable downloaded plugins | Launch Lode with `--safe-mode`. |

Packages and settings are shared by the app profile. Grants are per project. Catalog installs can resolve providers across participating catalogs and the official catalog. File installs use installed providers. Grant each dependency access separately. Rollback skips the reverted release on background checks until a newer release arrives.

Commands for downloaded plugins appear in the palette under **Community plugins**. You can assign shortcuts where the command permits it. A shortcut still requires project access to run.

Review saved desktop mounts under **Project access → Saved external folders** for the selected plugin. Mounts and sensitive grants depend on the project and release. The [compatibility matrix](plugin-compatibility.md) lists which capabilities require desktop, mobile opt-in, or trusted access.

On desktop, **Catalog tools → Plugin logs** also shows available session timing and resource samples. Use these when checking whether a plugin is slowing project startup or a particular action.

To make a plugin, start with [Build a plugin](build-a-plugin.md). Publish it from your own repository, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) for the community store.
