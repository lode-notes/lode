# Lode user guide

## Lode Web Clipper

Lode Web Clipper saves web articles, selections, links, and highlights as Markdown notes in your local project. It is currently awaiting submission to the browser extension stores. Until then, install your browser’s package from [GitHub Releases](https://github.com/lode-notes/lode-web-clipper/releases/latest).

1. In Lode Desktop, open your project and run **Open project folder** if you need to locate it.
2. Open the Web Clipper in your browser and capture a page, selection, link, or your saved highlights. Review the Markdown draft.
3. Click **Save to Lode Notes…** and save the `.md` file in your project folder. If the browser downloads it without a save dialog, move the file into the project yourself.
4. Open the new note in **Files**. If it doesn't appear, run **Refresh project**.

See [Lode Docs](https://docs.lodenotes.com/import-export/web-clipper/) for installation steps by browser, templates, and exporting images.

## Project workflow

- The first-run tour covers editing, links, and the command palette. Replay it from Settings or run **Take the guided tour**.
- Edit **Start here** or any sample note as soon as Lode opens. Sample edits are saved in the local app profile. **Open project** selects a local directory and grants the app access through the native picker. Use **Recent projects** to switch to a folder you opened before. In an open project, use the **+** button to create a note and **Refresh project** to rescan after changes outside Lode.
- **Live Preview** is the default editing mode. Headings and inline formatting appear as you type. The current line exposes its Markdown while you edit, and tables and standalone images display in place. Click a formatted block to edit its Markdown. Switch to **Source**, **Split**, or **Read** from the command palette or Layout. Lode autosaves after a short pause.
- **Markdown linting** flags skipped heading levels, inconsistent bullet markers, and trailing whitespace as you edit. Use **Enable Markdown linting** in the command palette and select an issue below the editor to jump to it.
- **Format Markdown** previews bullet and trailing-whitespace changes before writing files. In a local project, use **Select files** in the Files sidebar and choose **Format selected**, or run **Format Markdown** from the command palette for the current note. Formatting keeps Markdown hard breaks, code, and YAML frontmatter intact. Previous versions are available in File Recovery.
- When the open note changes outside Lode, the editor reloads it if there are no unsaved edits. If both versions changed, keep typing and choose **Keep my edits**, **Use the other version**, or **Compare** when ready. **File Recovery** in the command palette opens the local copies for preview, restore, or recovery as a new note. Unsaved drafts are checkpointed after ten seconds of editing and kept locally if Lode closes unexpectedly.
- **Settings → Backups** controls automatic backups of saved notes. By default, Lode keeps three daily copies for notes smaller than 1 MB and one weekly copy for notes at 1 MB or larger. Each group has its own copy limit and can use a schedule from ten minutes to 30 days or an accumulated count of characters added or deleted. A schedule starts with the first saved change and runs while the project is open. The copy limits apply to automatic backups. File Recovery keeps draft and outside-edit copies separately.
- In an open project, right-click a note in **Files** to rename, move, or delete it. Rename and move update wiki links and Markdown links across the project, including relative links in a moved note. Delete moves the file into **Lode Trash** inside the project. To recover it, move the Markdown file back from its subfolder in **Lode Trash**.
- Select Markdown and run **Extract selection to a new note**, or use the scissors icon next to a heading in **Outline** to extract its entire section. Choose a name and destination folder. Lode leaves a link in the source, updates links to the moved headings, and adjusts relative paths to attachments.
- Run **Merge note into another note** from the command palette or a note’s file menu. Choose the destination and **Append** or **Prepend**, then review the merged Markdown. Lode preserves links to both notes and adds a numeric suffix to incoming headings that conflict with destination headings. After a successful merge, the source goes to **Lode Trash**. The original notes and any rewritten notes are available in **File Recovery**.
- The right-hand **Outline** jumps to headings. Drag a heading by its grip to reorder it among its siblings, including its body and subheadings. With a heading focused, **Alt+↑** and **Alt+↓** also move it. Use **Ctrl+Z** to undo on Windows and Linux, or **⌘Z** on macOS.
- Open **Appearance → Themes** to choose a built-in theme. Lode starts in Dark mode with **Graphite**, paired with **Paper** in Light mode. **Solarized** and **Rosé Pine** have translucent workspace bars and sidebars. **Appearance → Colors** keeps edits with the theme you edited and lets you reset to its defaults.
- Use the palette icon next to a heading to color that heading in the current note. These overrides are saved locally per color mode.
- **Ctrl+K** opens the command palette for commands, note titles and text, and headings in the current note. Use `>` for commands, `#` for headings, arrow keys to select, and Enter to run. **Ctrl+P** and **Ctrl+Shift+P** open directly to commands. Use **⌘** on macOS.
- Open **Settings → Keyboard shortcuts** to search by action or key and change, clear, or restore app and editor shortcuts. Turn on **Vim-style editing** for Normal and Insert modes. Normal mode supports `hjkl`, `w`, `b`, `0`, `^`, `$`, `gg`, `G`, `x`, `dd`, `u`, and `Ctrl+R`. Enter Insert mode with `i`, `a`, `I`, `A`, `o`, or `O`, and return with `Esc`.
- Press **Alt+Q** to focus the other split pane. **Ctrl+Tab** toggles between the two most recently used tabs in the focused pane; change **Switch note tab behavior** in Keyboard shortcuts to cycle instead. **Ctrl+Shift+Tab** cycles backward. **Alt+Page Up/Down** scrolls the current note one page, and **Alt+Home/End** scrolls to its top or bottom.
- Type `/` at the beginning of a line in the editor to open slash commands. Type after the slash to filter, use **↑** and **↓** to select, and press **Enter** or click an action to run it. **Esc** dismisses the menu and keeps the text you typed. The same commands are available in the command palette, including headings 1–6, tasks and lists, Obsidian-style callouts, tables, links, images, code, formatting, and project templates.
- **Create template** makes an editable Markdown file in `Templates/`. **Insert template** inserts it at the cursor or replaces a selection. **New note from template** or **New note → Use template** creates a note from it. The picker includes subfolders.
- Templates can use `{{title}}` for the destination note’s filename stem, `{{date}}` for the local date (`YYYY-MM-DD`), `{{time}}` for the local time (`HH:mm`), and `{{prompt: Project name}}` for a field you fill in when applying the template. Repeated prompts with the same label reuse the same answer.
- **Open today’s note** reads `Templates/Daily.md` when creating a new daily note, with the same fields and placeholders. If that template is absent, Lode uses the built-in daily note layout.
- Use **Quick capture** or **Ctrl+Shift+Enter** to append a timestamped entry to `Quick Capture.md` at the root of the current project and return to your work. If no project is open, use **Choose project** before saving. **New timestamped note** opens a blank dated note in the current note’s folder. On Windows, run **Save Quick Capture shortcut** from the command palette to save a shortcut that works even when Lode is closed.
- In a daily note, run **Previous daily note** or **Next daily note** from the command palette. When **Tasks and Planning** is installed, **Open journal calendar** opens the planner’s Calendar view. Select a date, then choose **Open daily note** or **Open weekly note**. With the planner disabled, the command opens the standalone journal calendar, with saved notes highlighted. Daily notes use `Daily/YYYY-MM-DD.md`. Weekly notes use `Weekly/YYYY-Www.md`, following ISO weeks that start on Monday. Create `Templates/Weekly.md` to customize new weekly notes. `{{date}}` is the selected day for daily notes and the Monday of the week for weekly notes.
- Use the buttons at the far left and right of the workspace bar to toggle the project and note sidebars. The note sidebar has **Outline**, **Backlinks**, and **Outgoing** tabs. Commands can open any tab and toggle the sidebars.
- Run **Show local graph** in the command palette or click **Local graph** in **Outgoing**. It opens a list of up to 30 directly linked notes and shows which way each link goes. Click a result to open it, or use **Refresh local graph** to pick up edits. The graph starts closed and only loads when opened.
- Use **Bookmark current file** in the command palette or the bookmark icon beside a heading in Outline. You can also bookmark a note search from the command palette. The project sidebar’s **Bookmarks** tab opens and removes bookmarks. Lode keeps each project’s bookmarks in the local app profile.
- Open **Layout** from the tool rail to apply a preset. Dock either sidebar on either side, hide sidebars, change reading width, or place source and preview side by side or stacked. Drag the dividers or focus one and use the arrow keys to resize. Lode remembers the current layout across launches.
- Choose **Off**, **Simple**, or **Detailed** under **Layout → Status bar**. Simple shows the active note’s word count and save state. Detailed adds character and line counts, typing mode, and the last save time when available.
- The status bar shows an estimated reading time and counts the words and characters in the current selection. Use **Layout → Writing controls** to show or hide editor line numbers and the formatting toolbar.
- Click a folding arrow beside a heading to collapse or expand its section. Click a Markdown task checkbox in **Live Preview**, **Split**, or **Read** to update the saved note.
- Open **Workspaces** from the tool rail to save or reopen a named layout for the current project. A workspace remembers your open and pinned tabs, active notes, note views, and sidebar settings. Use **Split notes** to work with two groups of tabs and **Swap note panes** to exchange their positions. To update a workspace, enter its existing name under **Save current layout**.
- The desktop title bar shows the active file’s full path. Each note displays its filename without `.md` in the tab and as a title above the Markdown. Headings decrease in size from H1 through H6 in Live Preview and Read.
- Open **Appearance → Typography** for independent interface, note, heading, and source font choices. Adjust text sizes, the title and heading scales, and note line spacing. Windows lists installed families on demand, and a family name can also be entered manually.
- **Appearance → Typography → As you type** lets you turn automatic curly quotes, apostrophes, en and em dashes, and ellipses on or off. Arrow shortcuts (`->` and `<-`) are opt-in. Press **Backspace** immediately after a substitution to keep the literal characters.
- **Switchyard** and **Folio** are built-in Lode CSS themes; click either in **Appearance → Themes** to apply it. You can also browse and install additional CSS themes. **Colors** and **Typography** keep personal edits when a theme updates. **Export palette** and **Import palette** share JSON color and typography presets.
- Authors can install a local `.css` or `.lode-theme`, live-reload a source file, or add ordered CSS snippets in **Appearance → Themes**. Press **Ctrl+Shift+F12** (**⌘+Shift+F12** on macOS) to pause custom styles. See [theme authoring](theme-authoring.md) for CSS hooks, assets, and catalogs.
- `[[Note]]`, `[[Folder/Note|Label]]`, and relative Markdown links navigate the project. Markdown image links and `![[image.png]]` display project images, including PNG and SVG, inline or on their own line. Use `![[diagram.svg|400]]` for a 400-pixel preferred width. Other attachments can be saved as a copy through a native dialog.
- Paste a screenshot or drop one or more files into a note. Lode copies them into the project and adds relative Markdown links. Images appear in the note, and standalone links to supported audio and video show playback controls in Live Preview and Read. The WebView supplies playback codecs.
- **Settings → Attachments** chooses where new files go in each project. The default is **Beside the note**. Choose **In an Attachments subfolder beside the note** to keep note folders tidy, or **In one shared project folder** to select a folder for all new attachments. Existing attachments keep their locations when you change this setting.
- Open **Attachment inspector** from the command palette or **Settings → Attachments**. **Check now** finds unresolved local Markdown and wiki embeds, byte-identical images, and files with no resolved links from scanned Markdown notes. Click a finding to open the source note or attachment. The inspector is read-only and works offline. It defaults to **Manual only**; choose an interval from one minute to one hour to recheck automatically while the project is open. Each project remembers its own schedule.
- Run **Record audio** from the command palette while editing a project note and allow microphone access when prompted. **Stop recording** saves an audio file in the configured attachment folder and adds a playback link at the end of the note. The WebView selects a supported format, with WebM/Opus preferred.
- Use `> [!tip] Title` for a callout. Add `+` or `-` after `[!tip]` to make it foldable and set its initial state. Use `==text==` to highlight and `%%comment%%` to hide comments from the rendered note.
- Add footnotes with `[^name]` and a `[^name]: Footnote text` definition, or write `^[Inline footnote text]`. Read and Split previews show the numbered list with links back to each reference.
- End a paragraph with `^block-id` and link to it with `[[Note#^block-id]]`. Embed a whole note with `![[Note]]`, a section with `![[Note#Heading]]`, or a block with `![[Note#^block-id]]`. Previews expand up to three levels of embeds and show a link when an embed is circular or exceeds the preview limit.
- Type `[[` to suggest notes and frontmatter `aliases`. Use `[[Note#` for that note’s headings or `[[#` for headings in the current note. Press **Enter** or **Tab** to insert a suggestion. In a writable project, you can create a missing note from the suggestions or by following its wiki link.
- Choose **Present slides** in the command palette to present the current Markdown note fullscreen. Separate slides with a top-level `---` on its own line, leaving a blank line before it so Markdown treats it as a separator. Navigate with **←** or **↑** and **→** or **↓**, and press **Esc** to return to the note. Tables and project images display as they do in Read view.
- Open **Print and export** from the command palette to print, save a PDF, or export HTML with embedded images. Choose **Slides** and separate slides with blank lines and a line containing only `---`. Windows saves PDFs directly through WebView2. PDF attachments have an **Open in system viewer** action.
- In **Print and export → More formats with Pandoc**, export the current note to Word, OpenDocument, EPUB, PowerPoint, RTF, plain text, Markdown variants, and other markup formats supported by your installation. Install [Pandoc](https://pandoc.org/installing.html) separately, then use **Check again** or **Locate Pandoc…**. Conversion runs locally. Word, OpenDocument, and PowerPoint can use a reference document for styles and layout. PowerPoint uses the same `---` slide separators as presentation mode. Markup outputs may need edits to image references or formatting before reuse.
- **Ctrl+V** (Mac: **Cmd+V**) converts rich clipboard content to Markdown, turns clearly rectangular tab-separated grids into tables, and saves copied images as local attachments in a project. Paste a web URL over selected words to use them as the link label. **Ctrl+Shift+V** (Mac: **Cmd+Shift+V**) inserts only the clipboard’s plain text. Each paste has its own undo step.
- Right-click in the editor or use the command palette for **Paste as table** (including CSV and single-column data), **Paste as code block**, **Paste as quote**, and **Paste as attachment** (save an available clipboard file instead of importing it). Assign or change their shortcuts in **Settings → Keyboard shortcuts**. The **Open Paste Lab** command is still available for previewing conversions and importing PDFs.
- Run **Import PDF** from the command palette to create a Markdown note in the current note's folder or the project root. Import shows page progress and can be cancelled. You can also choose, drop, or paste a PDF in **Paste Lab**, or paste it directly into a note if the OS and WebView expose the file on the clipboard. The limit is one PDF up to 100 MiB. PDF.js uses heading tags where available and infers headings, paragraphs, and simple lists from the text layout otherwise. Complex layouts and some fonts may need cleanup.
- Search for table commands in the command palette or right-click a table to format it, insert, delete, and move rows or columns, set column alignment, sort, transpose, or copy CSV. Click a cell in Live Preview to edit it. **Tab** and **Shift+Tab** move between cells, **Enter** moves to the next row or adds one, and **Shift+Enter** leaves the table. In a blank cell, you can fill in the sum or average of the numbers above it. For Markdown notes with formula comments such as `<!-- TBLFM: @>$2=sum(@I..@-1) -->`, **Recalculate table formulas** supports `sum` and `mean` over cell ranges with a single destination cell.
- Right-click a note, link, or file for actions. **Settings → Right-click menu** switches between **Simple** editing and navigation actions and **Advanced** actions like formatting, find in note, plain-text paste, copying note links, and showing backlinks.
- Use **Settings → Performance** to turn off interface animations and popup blur independently, or toggle note-link hover previews. Animations respect your system’s reduced-motion setting. Changes apply immediately and are saved for next time.
- **Settings → Editor caret** controls the caret shape, blinking, and typing mode. **Insert** toggles between Insert and Overwrite in the editor. Overwrite shows a block caret and replaces existing characters as you type.
- Use **Settings → Export settings** to back up your preferences, including appearance, note-specific colors, and project-specific settings. This file also contains bookmarks, saved workspaces, and project paths. **Import settings** replaces them after confirmation. Keep a separate copy of your project folder for notes and attachments.

## Vault search

Open **Search** in the project sidebar or press **Ctrl+Shift+F** (**⌘⇧F** on macOS). If text is selected in the editor, the shortcut starts with that selection. Vault Search indexes Markdown, JSON Canvas cards, PDF pages, screenshot text, and timestamped `.vtt` and `.srt` transcripts alongside file names and paths. It runs locally with community plugins disabled.

- Open a Markdown excerpt to select it in the note, or a PDF excerpt to open its original page.
- Choose **Set up OCR** in Search or enable OCR in **Paste Lab** to index raster images and PDFs with scanned pages. Search uses the installed language files or a local Tesseract installation. Extracted text is cached on the device.
- Add a UTF-8 `.vtt` or `.srt` next to its recording. For `Interview.wav`, use `Interview.wav.vtt` or `Interview.vtt` if the base name is unique in that folder. Selecting a cue seeks to its timestamp. Standalone transcripts show the timestamp and excerpt in Lode.

| Find | Example |
| --- | --- |
| Words, phrases, and exclusions | `launch (review OR "next steps") -draft` |
| Files, folders, extensions, aliases, and tags | `path:Projects/ file:*.md tag:#work`, `alias:Roadmap`, `ext:pdf` |
| Words together in one line, block, or section | `line:(launch date)`, `block:(contact email)`, `section:(risks owners)` |
| Headings and tasks | `heading:Decisions`, `task-todo:invoice`, `task-done:review` |
| YAML property values and ranges | `[status:Active OR Draft] [effort:<5]`, `[due:>=2026-01-01]`, `[owner:null]` |
| Regular expressions and case | `content:/ticket-\d+/i`, `match-case:NASA` |

Results sort by relevance, name, path, number of matches, or file dates. Use the bookmark button to save a keyword query, or copy the matching file links. **Search syntax and options** explains the current query and lets you include hidden folders or collapse excerpts. Markdown edits in Lode enter the index as you type. Use **Refresh search index** after editing a closed note or attachment in another app.

To look for related ideas, expand **Local semantic search** and choose **Search by meaning**. This mode takes a plain-language query and ranks up to 100 files by passage similarity. It requires Ollama running on this device at `127.0.0.1:11434` and an installed embedding model such as `nomic-embed-text`. Lode sends the query and eligible passages to that local service when you choose this mode. Embeddings stay in memory for the open project.

Embed a live list of results in a note with a fenced `query` block. In Live Preview, Split, and Read, **Open in Search** opens the full results.

````markdown
```query
tag:#work task-todo:invoice
```
````

## Bases and Dataview

Run **Create base** from the command palette, or open an existing **.base** file from Files. **Configure view** changes columns, layout, filters, sort order, grouping, and summaries. **Add view** saves another table, list, or gallery in the same file. Click an editable cell or card property to update the underlying Markdown note. Use **Edit YAML** for nested filter groups, additional summary columns, custom summaries, and other supported settings. [Obsidian Bases syntax](https://obsidian.md/help/bases/syntax)

Use **Copy embed** to insert a saved view in a note, for example `![[Budget.base#This month]]`. A fenced `base` block can also hold YAML directly. Both render in Live Preview, Split, and Read.

Lode also renders fenced Dataview **TABLE** and **LIST** queries with `FROM`, `WHERE`, `SORT`, `GROUP BY`, and `LIMIT`. These queries can read YAML frontmatter and common `field:: value` inline fields. Edit inline fields in the note source. The expression engine supports arithmetic, comparisons, logic, and a set of string, number, list, date, and file functions. Plugin-provided view types, DataviewJS, and other Dataview query types are outside this compatibility subset. [Dataview query reference](https://blacksmithgu.github.io/obsidian-dataview/queries/structure/)

````markdown
```dataview
TABLE budget, spent, budget - spent AS "Remaining"
FROM "Projects" AND #active
WHERE budget > 0
SORT spent DESC
```
````

Run **Browse vault properties** to see each YAML property’s types and which notes use it. Select a property and preview a rename or a type conversion. The preview lists conflicting names, incompatible values, and unreadable YAML. If a saved query uses the old name, update the query after renaming the property.

## Vault-wide changes

- **Merge note into another note** combines two notes, updates links in Markdown and Canvas, and moves the source to Lode Trash. Identical content appears once when its links have the same destination.
- **Repair broken links** finds missing file targets, headings, and blocks. Choose one broken target and its replacement. The repair applies wherever that target is broken, including Markdown references and Canvas cards.
- **Consolidate duplicate attachments** lets you choose which byte-identical copy to keep. Lode rewrites its Markdown and Canvas references and moves the extra copies to Lode Trash. The scan groups files by extension and skips Canvas, Bases, CSV files, and paired transcript files or recordings.

Use **Review affected files** to inspect each file before applying. Lode checks the preview against the project again before writing. Run **Undo last vault change** from the command palette to restore the most recent merge, property change, link repair, or consolidation for that project in one step. The undo record stays available after a restart. Undo checks every affected file before writing and stops if a file has been edited or its original path has been reused. Previous note versions are also available in **File Recovery**.

## Tasks and Planning

Open **Settings → Built-in plugins** and install **Tasks and Planning**, then run **Open task planner** from the command palette. The planner works offline and reads Markdown checkboxes across the vault. Use **Add task** to save to an existing note or the project’s **Task Inbox.md**.

- **Inbox** shows open tasks, points out overdue dates, and filters by text or priority. Click a task to edit its dates, priority, or recurrence, or click its note name to jump to the source.
- **Calendar** shows due, scheduled, and start dates. Select a day to see its tasks. **Agenda** lists dated tasks over a 7- or 30-day window.
- **Kanban** moves tasks among **To do**, **In progress**, and **Done**. Drag cards between columns or use each card’s status selector.

Dates, priorities, and recurrence live on the checkbox line. Lode reads Obsidian Tasks emoji fields and common Dataview-style fields such as `[due:: 2026-12-31]`. [Obsidian Tasks date fields](https://github.com/obsidian-tasks-group/obsidian-tasks/blob/main/docs/Getting%20Started/Dates.md)

```markdown
- [ ] Review the budget ⏫ 🔁 every month on the last day ⏳ 2026-12-28 📅 2026-12-31
```

Completing a recurring task keeps the completed line and adds the next occurrence. Supported rules include daily, weekday, weekly, monthly, and yearly repeats, intervals such as `every 2 weeks`, and selected weekdays or month days. Add `when done` to count from completion. [Obsidian Tasks recurrence syntax](https://github.com/obsidian-tasks-group/obsidian-tasks/blob/main/docs/Getting%20Started/Recurring%20Tasks.md)

## Flashcard Review

Install **Flashcard Review** under **Settings → Built-in plugins**. Place the cursor on a note line and choose **Turn line into flashcard** from the command palette or right-click menu. A line written as `Question :: Answer` fills in both fields. Edit them before saving, or run the same command on a card line to update it.

Run **Review flashcards**, reveal the answer, and rate your recall. **Again** brings the card back in ten minutes. **Hard** schedules it sooner than **Good**, and **Easy** gives it the longest break. The review dialog shows the next due time when the queue is empty.

Cards live in Markdown with a stable ID. Review history stays offline in this app profile for each project. Renaming a note keeps its cards on schedule. Uninstalling the plugin leaves both cards and review history available for reinstalling later.

## Import Inbox

In Lode Desktop, install **Import Inbox** under **Settings → Built-in plugins**. Open a project and run **Open Import Inbox** from the command palette. Choose a folder inside the project. Drop PDFs, HTML, Markdown, text, CSV, TSV, or raster images into that folder or onto the inbox. Lode watches the folder while the project is open, including when the inbox dialog is closed.

- Use **Conversion rules** to match file types or filename prefixes and choose destination folders, OCR options, and what to save with the note. The first matching rule applies. Enable automatic preparation to send matching files straight to review.
- Before importing, edit the Markdown, extracted metadata, note name, or destination. The first use of OCR may download the selected language. **Retry this file** reruns a failed or canceled conversion, and you can select a different rule first.
- Import Inbox applies the same text cleanup as **Clean Paste** to text files and converted drafts, regardless of the clipboard toggle. Existing Markdown files keep their text as written apart from line endings.
- Import writes the reviewed note and preserves the original file. Lode uses a fingerprint in the imported note to detect byte-identical copies even after they are renamed. Rules and completed imports survive restarts. Uncommitted review edits last for the active project session.

## Reading Highlight Sync

In Lode Desktop, install **Reading Highlight Sync** under **Settings → Built-in plugins**. Open a project, run **Open Reading Highlight Sync** from the command palette, and choose an export folder inside that project. Export highlights as **JSON** in KOReader and save or copy the export directly into that folder. KOReader still needs to produce the export; Lode doesn’t connect to your reader.

Lode checks the folder offline while the project is open, even with the dialog closed. It supports single-book and multi-book KOReader JSON exports up to 8 MiB. Highlights, reader comments, and available page and chapter details go into Markdown notes in **Reading Highlights**, grouped by title and author. Later exports append unseen highlights and leave existing text alone. Keep the synced notes in place and retain their hidden markers so future exports can find them and skip duplicates.

Use **Sync now** to check the folder or retry a failed export, and **Stop watching** to pause automatic imports. Uninstalling the plugin leaves imported notes and the folder setting intact.

## Diagrams and equations

Write inline LaTeX as `$x^2$` and display equations as `$$\frac{a}{b}$$` or between two lines containing only `$$`. Equations and their bundled math fonts work offline in Live Preview, Read, and slides.

Put diagrams in a fenced `mermaid` block. The first time you see one, click **Download Mermaid** in Lode Desktop. The verified 5.8 MB renderer includes Dagre and ELK, and subsequent diagrams are rendered locally from the cached plugin. Specify `config: { layout: elk }` in the diagram's YAML frontmatter when you want ELK. For example:

```mermaid
---
config:
  layout: elk
---
flowchart LR
  Note --> Draft --> Publish
```

Print and HTML export include rendered Mermaid diagrams if the renderer is installed; otherwise, the diagram source stays readable. Local images and equations need no plugin.

## Visual Workspace

Install **Visual Workspace** from **Settings → Built-in plugins**. It loads from the app and works offline. If you previously installed Graph Exploration, Visual Workspace is enabled automatically and keeps your graph color groups.

- **Canvas editor:** Run **New canvas** from the command palette or open a `.canvas` file from **Files** and choose **Edit canvas**. Add Markdown, project-file, or web-link cards and groups. Drag cards to move them, drag the corner to resize them, and use **Connect card** to connect two cards. The inspector edits labels, connector endpoints, arrows, colors, and geometry. Choose **Save canvas** to write the file. Moving a group also moves its contained cards.
- **Canvas previews:** Drag to pan, scroll to zoom, or choose **Fit**. Open file cards in Lode or reveal local images with **Show image**. Choose **Copy embed link** and paste it into a note, or type `![[My canvas.canvas]]`. Live Preview and Read display the saved canvas inline with an **Open canvas** button.
- **Graphs:** Run **Open vault graph** for the project overview or **Open local graph map** with a note open. Filter by name or path, include tags and attachments, or show or hide orphan nodes. Select a node to inspect its connections, open its file, or explore nearby nodes. In the local graph, set **Hops** to choose how far to follow links. Use **Color groups** to color notes that match Vault Search queries.
- **Property board:** Run **Open note property board** and choose a YAML property such as `status`. For example, a note with `status: In progress` in its frontmatter appears in **In progress**. Open a card and use **Edit note properties** to move it to another column.

## Vault Git

Install **Vault Git** under **Settings → Built-in plugins** in Lode Desktop. With Git available on your PATH, open a project and run **Open Vault Git** from the command palette. Open an existing repository at its root or choose **Initialize Git** for a new project.

Use **Changes** to review diffs for saved files, stage or unstage individual files, and commit the staged changes. Git uses your configured author name and email. Use **History** to browse commits reachable from the current branch and inspect their files. For a merge commit, the diff is relative to its first parent. These actions work offline.

To sync, configure a remote upstream and credentials in Git first. Vault Git supports a single HTTPS or SSH URL for both fetching and pushing. With a clean working tree, choose **Sync** and review the destination. Lode fetches the upstream branch and fast-forwards the local branch or pushes your local commits. If the histories have diverged, reconcile them in Git and refresh the panel.

Vault Git works with regular checkouts. Use Git directly for linked worktrees, repositories requiring custom local Git helpers, hooks, or signed commits. File Recovery continues to keep local copies separately from Git history.

## Vault Publish

In Lode Desktop, install **Vault Publish** under **Settings → Built-in plugins**. Open a local project and run **Publish vault as website** from the command palette. Select the Markdown notes to include, review the list and referenced images, then choose a parent folder for the export.

Open the exported **index.html** to browse and search offline. To publish it online, deploy the entire export folder to your static host. Each export creates a fresh folder. For updates, deploy the fresh folder as a complete replacement so removed pages also disappear from the hosted site.

The site includes full-text search, backlinks, heading and block links, and published-note embeds. Notes marked `publish: false` have their content excluded from the site and search index. References to excluded notes display as text. Referenced raster images can be included in the export.

## Offline Charts

1. Open **Settings → Built-in plugins** and click **Install** on **Offline Charts**. The plugin loads from the app and works without internet access.
2. In an editable note, select a Markdown table or place the cursor in it, then run **Create offline chart** from the command palette. To use a CSV instead, choose **Local CSV** and enter a path in the open desktop project, such as `Data/spending.csv`. CSVs must be UTF-8, comma-separated, and have a header row.
3. Choose **Bar**, **Line**, or **Scatter**, pick the X and Y columns, and click **Insert chart**. Bar and line charts use row order on the X axis. The Y axis, and both axes on a scatter chart, need numbers (for example, `42.50`).

```markdown
| Week | Spending |
| --- | ---: |
| Jun 1 | 42.50 |
| Jun 8 | 55.00 |
```

Set **Week** as X and **Spending** as Y. Add another row to the table and the chart updates in Live Preview or Split view. Linked CSV charts check for on-disk changes about once a second while displayed. The note stores the settings in a `lode-chart` block, so you can inspect or edit them in Source view. Keep the generated table marker above its table if you move the table. Uninstalling the plugin leaves the settings in the note; reinstalling restores the chart display.

## PDF import and OCR

Lode ships a pinned PDF.js engine and loads it on demand. PDF conversion and indexing work offline from the first use.

**Import PDF** uses OCR automatically on pages without selectable text. Choose **Re-OCR all pages** to render every page as an image and ignore the embedded text layer. Select the document’s language (English is the default). If needed, Lode downloads the OCR engine and model separately. The first English OCR download is about 18 MiB and uses [tessdata_best](https://github.com/tesseract-ocr/tessdata_best).

Lode verifies and caches the selected pack and the shared [Tesseract.js Core](https://github.com/naptha/tesseract.js-core) WebAssembly runtime (Apache-2.0). No separate system installation is required. To use OCR when converting PDFs in **Paste Lab** or pasting directly into notes, click **Enable OCR** in Paste Lab. **Turn OCR off** there keeps the files for later; **Advanced OCR options → Remove OCR downloads** deletes them.

PDF.js renders pages that have no extractable text. OCR can convert a simple, fully bordered grid to Markdown, using the first row as the header. Borderless tables, merged cells, and complex layouts may come through as text and need cleanup. Lode removes old Fast OCR packs from its cache on startup; if you were using Fast OCR, click **Enable OCR** to set up the replacement.

If you already have [Tesseract](https://github.com/tesseract-ocr/tesseract) (Apache-2.0) on `PATH`, **Advanced OCR options → Use installed Tesseract** uses it for the current session. Enter installed language codes separated by `+` (for example, `eng+deu`). `tesseract --list-langs` shows the available packs.

## Plugin SDK

In the desktop app, open **Settings → Community plugins → Browse community** to search the catalog and see a plugin’s details and any screenshot the author provided. You can browse while community plugins are off. Turn on community plugins, then choose **Install** on a listing or **Install from file** for a `.lode-plugin` package. Installing doesn't run code. Use the toggle in the details pane or in **Installed** to enable it for the open project. **Remove** uninstalls it from the profile. Lode does not vet community plugins or require their source to be public. Only enable authors and packages you trust.

Installed packages are shared by projects in the local app profile (`Lode-data/plugins/` for portable Windows). Access is granted per project. A plugin with configurable options has a **Settings** button; its preferences apply to every project where it is enabled in that profile. Commands may ask to read/open or create Markdown notes; paste transforms receive only the clipboard text, its source type, and their own settings. Plugins run outside the editor's WebView in a limited JavaScript context. Once installed, plugins that don't depend on online services work offline. Check for updates manually; the previous version is kept for rollback. Quit Lode and relaunch with `--safe-mode` to temporarily disable all community plugins without uninstalling them.

**Authors:** [Copy the GitHub starter](../templates/github-plugin) into a repository. It includes example hooks, SDK types, tests, and packaging. Pull requests build a test package; version tags publish it as a GitHub release.

**Catalog maintainers:** Set up a [static GitHub catalog](../templates/github-catalog). To use it by default, set `LODE_PLUGIN_CATALOG_REPO` to its `owner/repo` at build time. You can also enter it in **Browse Community**.

**Lode AI:** The [optional plugin](../plugins/lode-ai/README.md) adds **Ask AI…** to the command palette and note menu. Review the context before sending it to a local OpenAI-compatible server or to OpenAI, Gemini, Anthropic, or Hugging Face with your own key.

Enabled plugins can add custom screens to the command palette. See the [SDK’s custom panel example](../packages/plugin-sdk/README.md#custom-panels).

The SDK types are in `packages/plugin-sdk` and can be packed locally:

```powershell
npm pack --workspace @lode/plugin-sdk
```

## Windows smoke check

1. Launch Lode and follow a wiki link in the sample. Check Backlinks and search for `clipboard` to find a text match.
2. Open a disposable folder with a Markdown file, a subfolder, and an image. Open the image and preview it through a Markdown link.
3. Create a note, paste formatted text, and confirm it becomes Markdown. Switch notes immediately after editing, then reopen the note and inspect its file on disk.
4. Edit the same note from another editor. Verify Lode reports the conflict and offers to copy the unsaved draft.
5. Run **Open today’s note** from Commands. Verify Deny creates nothing and Allow opens a single note in `Daily`.
6. Type a heading and formatted list in Live Preview, then click the heading in Outline. Move it past a sibling, check that its body and subheadings moved with it, and undo the move.
7. Change the editor background, one heading level, and one specific heading. Switch color modes and restart Lode to verify both palettes keep their settings.
8. Use the command palette to search note text, then type `#` and jump to a heading. Run **Show backlinks** and verify the right sidebar switches tabs.
9. Open Typography, select an installed family, and change the note size. Switch to Read view and restart to verify the typography settings carry over.
10. Bookmark a file, a heading, and a search. Reopen them from **Bookmarks**, remove one, and open a different project to check that the lists stay separate.
11. Apply **Right dock**, resize a sidebar, then enable a stacked split. Restart Lode and check that the pane positions and sizes are restored.
12. Open Settings and a note context menu to see the short entrance animations. Check that Settings blurs its backdrop and the note stays sharp behind the context menu. In **Settings → Performance**, turn off **Interface animations** and **Popup blur** and confirm Settings opens without motion or blur. Restart to verify both choices persist, then re-enable animations and turn on the system’s reduced-motion preference to verify dialogs still open without motion.
13. Paste a selection with headings, emphasis, a list, and a table from Word into a note; confirm the Markdown in Source view. In **Paste Lab**, choose or drop a PDF with selectable text and headings. If the WebView exposes copied files, paste a PDF directly into a note too. Confirm Markdown headings and page progress, then cancel a longer import and verify the previous result is still there.
14. In a fresh profile, run **Import PDF** with both scanned and selectable pages. Confirm the PDF engine setup appears on first use, only scanned pages use OCR, and the new Markdown note opens with the text in order. Restart offline and repeat with **Re-OCR all pages** checked; confirm the cached engine and OCR files work on every page. Cancel a longer import and verify no note is created.

15. Build the GitHub starter with `npm ci` and `npm test` in `templates/github-plugin`. In a disposable project, verify that **Install from file** is unavailable until community plugins are turned on. Install the starter, confirm it starts disabled, change its greeting in **Settings**, then enable it and run the command. Confirm the saved greeting survives a restart and the command is absent in a second project and after launch with `--safe-mode`. Remove the plugin and confirm it disappears from **Installed**. With a test catalog, also check both screenshot and placeholder cards, and verify that **Download** leads to a disabled toggle in the gallery.
16. In a disposable project, add a missing image embed, the same image under two names, and an unlinked file. Run **Attachment inspector → Check now** and confirm that all three findings appear. Set **Every 1 minute**, close the inspector, and add the missing image. Reopen the inspector after a minute and confirm the broken embed no longer appears. Switch projects to verify that results and schedules stay separate. Run `npm run check:attachment-inspector` for automated scanner tests.
17. Install **Offline Charts** in Plugins. Chart the example spending table, add a row, and confirm the chart updates in Live Preview and Split. Chart a project CSV, edit it outside Lode, and confirm the chart redraws. Reload the app and verify both charts render, then uninstall the plugin and verify their Markdown settings are still in the note. Run `npm run check:offline-charts` for automated tests.
18. Install **Visual Workspace**. Open a `.canvas` with Markdown cards, groups, and linked files in a disposable project. Verify pan, zoom, Fit, reload, and opening a file card. Open the vault graph and the local graph map, select a node, then choose **Open note**. Give some notes `status` properties and check their board columns. Uninstall the plugin and verify `.canvas` files still open as attachments. Run `npm run check:visual-workspace` and `npm run check:visual-workspace-browser` for automated tests.

## Release milestones

Windows is the first build and test target. See [platform compatibility](platform-compatibility.md) for Linux, macOS, and mobile status.

The [Lode Sync guide](lode-sync.md) covers the Windows preview and current limits.

Use the same Windows machine and a copy of the same note folder for Lode and Obsidian when establishing a performance baseline. Record installer bytes, cold startup to a usable note, idle memory for the whole process tree, and rich-paste latency through the completed editor update. Record the app versions and clipboard input and repeat the measurements before tuning.

See the [on-demand feature size audit](on-demand-features.md) for candidates to move out of the base install.
