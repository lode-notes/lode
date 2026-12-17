# Lode user guide

For step-by-step guides by topic, start with the [Lode documentation](site/src/content/docs/index.md).

Use [General settings](site/src/content/docs/settings/general.md) to find the editor and project controls, [Keyboard shortcuts](site/src/content/docs/settings/keyboard-shortcuts.md) for default bindings and contextual keys, and [Official and community plugins](site/src/content/docs/settings/plugins.md) for installation, configuration, and platform support.

## Lode Web Clipper

Save articles, selections, links, and highlights as Markdown notes in a project. Lode Web Clipper is awaiting submission to the browser extension stores; in the meantime, install it from [GitHub Releases](https://github.com/lode-notes/lode-web-clipper/releases/latest). See the [Web Clipper guide](site/src/content/docs/import-export/web-clipper.md) for browser-specific installation and how to save clips and images.

1. In Lode Desktop, open your project and run **Open project folder** if you need to locate it.
2. Open the Web Clipper in your browser, choose what to capture, and review the Markdown draft.
3. Click **Save to Lode Notes…** and save the `.md` file in your project folder. If the browser downloads it without a save dialog, move the file into the project yourself.
4. Open the new note in **Files**. If it doesn't appear, run **Refresh project**.

## Project workflow

- The first-run tour points out your files, Markdown editing, note links, the command palette, and Lode Sync. Replay it from Settings or run **Take the guided tour**.
- The installed app opens **Sample project** on first launch. It is a local folder, and edits to **Start here** and the other notes save directly to their Markdown files. Use **Open sample project** in the command palette to return to it. On desktop, use **Open project folder** to locate it in your file manager.
- In Lode Desktop, choose **Open project** on the left to reopen a recent project, star a favorite, or use **Open folder…** to select a local directory. Choose **Open in new window…** to work in two projects side by side. In an open project, use the **+** button to create a note and **Refresh project** to rescan after changes outside Lode.
- **Live Preview** is the default editing mode. Headings and inline formatting appear as you type. The current line exposes its Markdown while you edit, and tables and standalone images display in place. Click a formatted block to edit its Markdown. Switch to **Source**, **Split**, or **Read** from the command palette or Layout. Lode autosaves after a short pause.
- **Markdown linting** flags skipped heading levels, inconsistent bullet markers, and trailing whitespace as you edit. It also checks the spacing, final newline, and default code fence language rules enabled in the formatter. Turn it on in **Settings → General → Editor** or run **Enable Markdown linting** from the command palette. Select an issue below the editor to jump to it.
- **Format Markdown** previews changes to the current note in a local project. To format several notes, use **Files → Select files → Format selected**, or run **Format project Markdown** to preview all notes and choose which ones to update. The formatter remembers your rules on this device. It can standardize bullets, trim removable trailing whitespace, add blank lines after frontmatter or around top-level headings and fenced code blocks, collapse extra blank lines between blocks, add a final newline, and label untagged top-level code fences. Previous versions are available in File Recovery.
- When the open note changes outside Lode, the editor reloads it if there are no unsaved edits. If both versions changed, keep typing and choose **Keep my edits**, **Use the other version**, or **Compare** when ready. **File Recovery** in the command palette opens the local copies for preview, restore, or recovery as a new note. Unsaved drafts are checkpointed after ten seconds of editing and kept locally if Lode closes unexpectedly.
- In a local project, run **File Recovery for current note** to see only its versions. Use **Show all project versions** to clear the filter. **Reload note from disk** reopens the note in the focused pane and asks before replacing unsaved edits. Lode keeps those edits in File Recovery if you confirm.
- Run **Compare two notes** and choose the two files, or open a note and run **Compare current note with recovery snapshot** to choose one of its saved versions. The comparison shows both Markdown sources side by side and gives the first line that differs. Open notes include their current edits.
- **Settings → Backups** controls automatic backups of saved notes. By default, Lode keeps three daily copies for notes smaller than 1 MB and one weekly copy for notes at 1 MB or larger. Each group has its own copy limit and can use a schedule from ten minutes to 30 days or an accumulated count of characters added or deleted. A schedule starts with the first saved change and runs while the project is open. The copy limits apply to automatic backups. File Recovery keeps draft and outside-edit copies separately.
- In an open project, right-click a note in **Files** to rename, move, or delete it. Rename and move update wiki links and Markdown links across the project, including relative links in a moved note. Delete moves the file into **Lode Trash**. Run **Browse project Trash**, choose a file, and review the restore path. If the original folder is missing or the name is in use, choose an existing folder or another name. Older Trash entries may require you to choose the folder yourself.
- Select Markdown and run **Extract selection to a new note**, or use the scissors icon next to a heading in **Outline** to extract its entire section. Choose a name and destination folder. Lode leaves a link in the source, updates links to the moved headings, and adjusts relative paths to attachments.
- Run **Merge note into another note** from the command palette or a note’s file menu. Choose the destination and **Append** or **Prepend**, then review the merged Markdown. Lode preserves links to both notes and adds a numeric suffix to incoming headings that conflict with destination headings. After a successful merge, the source goes to **Lode Trash**. The original notes and any rewritten notes are available in **File Recovery**.
- The right-hand **Outline** jumps to headings. Drag a heading by its grip to reorder it among its siblings, including its body and subheadings. With a heading focused, **Alt+↑** and **Alt+↓** also move it. Use **Ctrl+Z** to undo on Windows and Linux, or **⌘Z** on macOS.
- Open **Appearance → Themes** to choose a built-in theme. Lode starts in Dark mode with **Graphite**, paired with **Paper** in Light mode. **Solarized** and **Rosé Pine** have translucent workspace bars and sidebars. **Appearance → Colors** keeps edits with the theme you edited and lets you reset to its defaults.
- Use the palette icon next to a heading to color that heading in the current note. These overrides are saved locally per color mode.
- **Ctrl+K** opens the command palette. Use `>` for commands, `#` for headings in the current note, the arrow keys to highlight, and **Enter** to open or run. **Ctrl+P** and **Ctrl+Shift+P** open directly to commands. Use **⌘** on macOS.
- Use `##` to jump to a heading anywhere in the project or `@` to find a heading, inline tag, link, embed, or callout in the active note. Highlight another note and press **Alt+Right** or choose **Search note symbols** to look inside it. Press **Alt+Left** or choose **Back to results** to return to the previous search. Choose **Linked notes** to browse incoming and outgoing links to other notes.
- Use **Open tabs**, **Recently closed tabs**, **Recent files**, **Recently edited**, **Folders**, **Attachments**, **Tags**, **Saved searches**, or **Projects** to narrow the picker. Open and recently closed tabs show which pane each tab belongs to. **Open recently opened files** searches the current workspace’s tab history. **Open recently edited files** sorts project files by their last modification time. Saved searches include bookmarked palette and Project Search queries. Search with an exact title, a shorthand such as `ptm` for **Paste to Markdown**, a YAML alias, a path such as `Writing/Paste`, or a phrase from a note. Recent files and commands break ties between equally ranked matches.
- Run **Reveal active file in project tree** to locate the focused pane’s file in **Files**. **Go to parent folder** takes you to its containing folder or the project root. With a local project open in Lode Desktop, use **Reveal active file in system file manager** to locate the file outside Lode or **Open project folder** to open the project root.
- Run **New tab** and choose a file. Use **Go to tab 1**, **Go to tab 2**, and so on to jump to a position in the focused pane, or use **Search open tabs** to find a tab in either pane. **Move tab left** and **Move tab right** reorder the active tab within its pinned or unpinned group. **Close other tabs**, **Close tabs to the right**, and **Close unpinned tabs** work in the focused pane and preserve pinned tabs. Use **Browse recently closed tabs** to reopen a file in its previous pane.
- Use the arrow keys or select the ellipsis beside a result to show its options. Choose **Pin command** to keep it at the top of the palette. Pinned and recent commands appear above the results when the search is empty. Use **Move up**, **Move down**, or **Unpin command** on a pinned result. Run **Repeat last command** to use the most recent command again in the active pane or selection, when available. Pins and history are saved in the local app profile.
- In **Commands**, choose a category to browse its commands. Unavailable results explain what they need, such as an open project, an editable note, a Markdown selection, or an installed plugin. Use **Assign shortcut** or **Change shortcut** on a command result, then press the new keys. Lode reports conflicts and supports commands from community plugins allowed in the active project.
- Highlight a saved search, an **Insert template** result for a specific template, a saved workspace in the open project, or an available plugin action. Choose **Create named command**, enter a name, and optionally select **Pin command**. After saving, use **Assign shortcut** on the new result. Search for the name or browse **Named commands** to run, rename, or remove it. Names are saved in the local app profile. Commands for saved searches, templates, and workspaces run in their project. Named plugin actions require the same access as the original action.
- Highlight a note, heading, or file bookmark and use **Open in** to choose **Current tab**, **New tab**, **Background tab**, **Other pane**, or **New window**, then choose **Open**. **Current tab** replaces an unpinned active tab. **Background tab** keeps the current tab in focus, and **Other pane** creates a split if needed. The desktop app and browser sample support separate windows.
- Highlight a result to preview a note excerpt, supported images, audio, or video, or previously indexed PDF text. Use **Rename**, **Move**, **Bookmark**, **Copy link**, or **Reveal in Files** to act on the highlighted result. Actions depend on the result type. Rename and move return to the same scope and query when you finish or cancel.
- Choose **Select results** and click file results, or press **Shift+Enter** to start a selection from the keyboard. Once selecting, use **Enter** to check or uncheck the highlighted file. You can change the search or scope as you select. **Open selected** opens the chosen files within the tab limit and focuses the first selection. **Copy links** copies one Markdown link per result. **Move selected**, **Rename by pattern**, and **Archive selected** preview changes to the selected paths.
- Open **Tags** to browse nested tags and their notes. Use a tag’s actions to search for it, require or exclude it in the current search, or create a tag page. **Rename tag across project** updates a tag and its subtags in Markdown, YAML, and tag page aliases. When a destination tag already exists, Lode asks you to confirm the merge and saves the original notes in File Recovery.
- Run **Copy note link** to copy a Markdown link to the current note or **Copy project-relative path** to copy the active file's path. **Open current file in other pane** creates a split if needed and keeps the original pane open. While editing, search for **Find in note**, **Undo**, **Redo**, **Fold section**, **Unfold section**, **Fold all sections**, **Unfold all sections**, **Delete line**, or **Toggle overwrite**.
- Open **Settings → Keyboard shortcuts** to search by action, plugin name, or key and change, clear, or restore bindings. The same search lists contextual keys for lists, tables, Outline, slides, and supported trusted plugin shortcuts. Turn on **Vim-style editing** for Normal and Insert modes. Normal mode supports `hjkl`, `w`, `b`, `0`, `^`, `$`, `gg`, `G`, `x`, `dd`, `u`, and `Ctrl+R`. Enter Insert mode with `i`, `a`, `I`, `A`, `o`, or `O`, and return with `Esc`.
- Press **Alt+Q** to focus the other split pane. **Ctrl+Tab** toggles between the two most recently used tabs in the focused pane; change **Switch note tab behavior** in Keyboard shortcuts to cycle instead. **Ctrl+Shift+Tab** cycles backward. **Alt+Page Up/Down** scrolls the current note one page, and **Alt+Home/End** scrolls to its top or bottom.
- Type `/` at the beginning of a line in the editor to open slash commands. Type after the slash to filter, use **↑** and **↓** to select, and press **Enter** or click an action to run it. **Esc** dismisses the menu and keeps the text you typed. The same commands are available in the command palette, including headings 1–6, tasks and lists, Obsidian-style callouts, tables, links, images, code, formatting, and project templates.
- Run **Insert local date**, **Insert local time**, or **Insert local timestamp** at the cursor or over a selection. Open **Configure date and time formats** from **Settings → General → Editor** or from the command palette to set each format in your local app profile. The fields support `YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, and `Z` for the UTC offset. Wrap literal text in brackets, as in `YYYY-MM-DD[T]HH:mm:ssZ`.
- Run **Insert or refresh table of contents** to add a nested list of links to the active note's headings below its YAML properties. Run it again after changing headings. Keep the two Markdown comments around the list so Lode can refresh it in place.
- Run **Insert Mermaid block** or **Insert math block** to start a block or wrap selected text. Math renders offline. Mermaid insertion works offline and diagrams render once the optional Mermaid engine is installed.
- Select text in the active editor and search for **Uppercase selection**, **Lowercase selection**, **Title case selection**, **Slugify selection**, **Strip Markdown formatting**, or **Normalize punctuation**. Stripping formatting keeps text and link labels. Normalizing punctuation straightens quotes and replaces typographic dashes and ellipses with ASCII equivalents.
- Select Markdown in the active editor and run **Copy selection to another note**, **Append selection to another note**, or **Prepend selection to another note**. Find the destination by name, alias, or path and confirm the copy. **Copy selection** lets you choose either placement. Prepending places text below the destination’s YAML frontmatter, and the source note stays open.
- Run **Add property**, **Add alias**, or **Add tag** to edit YAML frontmatter in the active note. **Copy properties from another note** lets you choose a source and adds its missing fields to the active note. Existing fields keep their values. Use **Source** view if a field refers to a YAML anchor outside the copied fields.
- Use **Sort selected lines A–Z**, **Sort selected lines Z–A**, **Deduplicate selected lines**, **Join selected lines**, or **Remove blank lines**. These commands work on whole lines touched by the selection. Deduplication keeps the first copy of each identical line, and joining trims the lines and puts a space between them.
- Put the cursor in a heading section and run **Promote heading section** or **Demote heading section** to shift the heading and all its descendants by one level. **Move heading section up** and **Move heading section down** move the whole section past a sibling at the same level. Use **Undo** to reverse an edit in one step.
- Put the cursor on a task to use **Toggle task status** or **Cycle task status**. Cycling goes from **To do** to **In progress**, then **Done**, then back to **To do**. Use **Convert list item to task** to add an unchecked box to the current list item. These commands work with the built-in planner disabled.
- **Create template** makes an editable Markdown file in `Templates/`. **Insert template** inserts it at the cursor or replaces a selection. **New note from template** or **New note → Use template** creates a note from it. The picker includes subfolders.
- In Ctrl+K, search for a template by name or subfolder and choose **Insert template · Name** to insert it directly. Lode asks for any template fields before inserting. Select Markdown and run **Save selection as template** to name and save the selection in `Templates/` while keeping your note open.
- Templates can use `{{title}}` for the destination note’s filename stem, `{{date}}` for the local date (`YYYY-MM-DD`), `{{time}}` for the local time (`HH:mm`), and `{{prompt: Project name}}` for a field you fill in when applying the template. Repeated prompts with the same label reuse the same answer.
- Use date offsets such as `{{date+1w}}`, custom formats such as `{{date: YYYY/MM/DD}}`, and `{{include: Shared/Checklist}}` to reuse `Templates/Shared/Checklist.md`. `{{path}}` and `{{folder}}` use the destination note’s project-relative location. `{{selection}}` reuses selected Markdown on insertion, and `{{cursor}}` marks where to start typing.
- Search Ctrl+K for **New note from template · Name** to open a specific template and optionally bind a named command to a shortcut. Put `Default.md` in `Templates/_defaults/` for the project default or mirror a folder path, as in `Templates/_defaults/Projects/Default.md`. The **New note** dialog uses the closest default and offers **Create without template**.
- **Open today’s note** reads `Templates/Daily.md` when creating a new daily note, with the same fields and placeholders. If that template is absent, Lode uses the built-in daily note layout.
- Use **Quick capture** or **Ctrl+Shift+Enter** to append a timestamped entry to `Quick Capture.md` at the root of the current project and return to your work. If no project is open, use **Choose project** before saving. **New timestamped note** opens a blank dated note in the current note’s folder. On Windows, run **Save Quick Capture shortcut** from the command palette to save a shortcut that works even when Lode is closed.
- Run **Open journal note by date**, type a date such as `2026-01-31`, `yesterday`, `next week`, or `in 2 weeks`, and choose a daily or weekly note. **Previous daily note**, **Next daily note**, **Previous weekly note**, and **Next weekly note** step from the journal note in the focused pane.
- **Open journal calendar** opens the planner’s Calendar view when **Tasks and Planning** is installed, or the standalone calendar with saved notes highlighted. Select a date and choose **Open daily note** or **Open weekly note**. Daily notes use `Daily/YYYY-MM-DD.md`. Weekly notes use `Weekly/YYYY-Www.md`, following ISO weeks that start on Monday. Create `Templates/Weekly.md` to customize new weekly notes. `{{date}}` is the selected day for daily notes and the Monday of the week for weekly notes.
- Run **Append to today’s note**, **Append to this week’s note**, or **Append to a note**. The append form starts with the selected Markdown if you have a selection. For a chosen note, search for it and select **End of note** or a heading. Appending under a heading adds the text before the next heading. Lode keeps your original note open and returns focus to it after saving.
- Use the buttons at the far left and right of the workspace bar to toggle the project and note sidebars. The note sidebar has **Outline**, **Backlinks**, and **Outgoing** tabs. Commands can open any tab and toggle the sidebars.
- Run **Find unlinked mentions** from the command palette to open Backlinks and scan for text that mentions the current note. Review the matches and use **Link mention** to turn one into a link.
- Run **Find orphan notes**, **Find notes with no outgoing links**, or **Find duplicate titles** for a filterable list of project notes. An orphan has no resolved links to or from another note. The outgoing check looks for resolved links to other notes. Duplicate titles match Markdown filenames across folders, ignoring case and the `.md` extension.
- Run **Show local graph** in the command palette or click **Local graph** in **Outgoing**. It opens a list of up to 30 directly linked notes and shows which way each link goes. Click a result to open it, or use **Refresh local graph** to pick up edits. The graph starts closed and only loads when opened.
- Use **Bookmark current file** in the command palette or the bookmark icon beside a heading in Outline. You can also bookmark a note search from the command palette. The project sidebar’s **Bookmarks** tab opens and removes bookmarks. Lode keeps each project’s bookmarks in the local app profile.
- Open **Layout** from the tool rail to apply a preset. Dock either sidebar on either side, hide sidebars, change reading width, or place source and preview side by side or stacked. Drag the dividers or focus one and use the arrow keys to resize. Lode remembers the current layout across launches.
- Run **Split right** or **Split down** to arrange two tab groups side by side or one above the other. **Move current tab to other pane** transfers the tab, including its pin. **Duplicate tab into split** keeps both copies open. Either command can create the second pane.
- Run **Toggle focus mode** to work in the active note pane with the sidebars and toolbars hidden. Run it again or choose **Leave focus mode** to restore the workspace layout. **Toggle reading width** cycles through narrow, standard, and wide for Live Preview and Read. Use **Focus editor** in an editing view, **Focus project tree** to reach **Files**, or **Focus note sidebar** to focus its current tab.
- Choose **Off**, **Simple**, or **Detailed** under **Layout → Status bar**. Choose whether to show reading time. Detailed can also show characters, lines, and estimated sentences from the Markdown source, along with typing mode and the last save time when available.
- Select text in the editor or Read view to switch the word count and reading time to the selection and see its character count. Click the word count or run **Project writing statistics** from the command palette to see totals across the project’s Markdown notes, including unsaved edits.
- Turn on **Word counts in Outline** under **Layout → Sidebars** to see how many words each section contains, including its heading and subheadings. Change line numbers in **Layout → Writing controls** and the formatting toolbar in **Layout → Toolbars**.
- Use the toolbar’s **Font** controls to style selected text or a Markdown link. Active styles highlight as you move the cursor. Use **Paragraph style** for Normal and Headings 1–6, and **Increase level** or **Decrease level** to change a heading or the nesting of a list item. See the [inline styling reference](site/src/content/docs/notes/editing.md#style-text-and-links) for the Markdown syntax.
- In an editing view, scroll past the end until the last line is at the top. Enable **Layout → Writing controls → Typewriter mode** to keep the cursor near the middle as you type or move between lines.
- On desktop, run **Toggle distraction-free mode** from the command palette (**Ctrl+Shift+D** or **⌘⇧D**) while editing. It fills the screen with the active editor and hides the tabs and toolbars. Set **Lines above the cursor** and **Lines below the cursor** in **Layout → Distraction-free mode**. Set both to **0** to show just the current line. Press **Esc** or right-click and choose **Leave distraction-free mode** to return to your layout.
- Click a folding arrow beside a heading or list item to collapse or expand it. In an editor, drag a list item by its grip to reorder it and its children among siblings. Press **Tab** or **Shift+Tab** to change the branch’s nesting. At the end of a parent item, press **Enter** to add a child or **Shift+Enter** to continue the item on the next line.
- Click a Markdown task checkbox in **Live Preview**, **Split**, or **Read** to update the saved note.
- Run **Save current workspace** and enter a name. In the palette’s **All** or **Projects** results, type a recent or local project name to switch to it, or type a saved workspace name to open its project and restore its layout. Desktop may ask you to confirm folder access. **Workspaces** on the tool rail lists the layouts for the current project. A workspace remembers your open and pinned tabs, active notes, note views, and sidebar settings. Save under an existing name to update it. Use **Split notes** to work with two groups of tabs and **Swap note panes** to exchange their positions.
- The desktop title bar shows the active file’s full path. Click the title above the Markdown to rename the file. Press **Enter** or click away to save the new name, or press **Escape** to cancel. The title is separate from Markdown headings, which decrease in size from H1 through H6 in Live Preview and Read.
- Open **Appearance → Typography** for independent interface, note, heading, and source font choices. Adjust text sizes, the title and heading scales, and note line spacing. Windows lists installed families on demand, and a family name can also be entered manually.
- **Appearance → Typography → As you type** lets you turn automatic curly quotes, apostrophes, en and em dashes, and ellipses on or off. Arrow shortcuts (`->` and `<-`) are opt-in. Press **Backspace** immediately after a substitution to keep the literal characters.
- **Switchyard** and **Folio** are built-in Lode CSS themes; click either in **Appearance → Themes** to apply it. You can also browse and install additional CSS themes. **Colors** and **Typography** keep personal edits when a theme updates. **Export palette** and **Import palette** share JSON color and typography presets.
- Authors can install a local `.css` or `.lode-theme`, live-reload a source file, or add ordered CSS snippets in **Appearance → Themes**. Press **Ctrl+Shift+F12** (**⌘+Shift+F12** on macOS) to pause custom styles. See [theme authoring](theme-authoring.md) for CSS hooks, assets, and catalogs.
- `[[Note]]`, `[[Folder/Note|Label]]`, and relative Markdown links navigate the project. Markdown image links and `![[image.png]]` display project images, including PNG and SVG, inline or on their own line. Use `![[diagram.svg|400]]` for a 400-pixel preferred width. Other attachments can be saved as a copy through a native dialog.
- With an attachment open in the focused pane, run **Save a copy of attachment**. On desktop, **Open attachment in system viewer** opens a PDF in the system’s default viewer.
- Paste a screenshot or drop one or more files into a note. Lode copies them into the project and adds relative Markdown links. Images appear in the note, and standalone links to supported audio and video show playback controls in Live Preview and Read. The WebView supplies playback codecs.
- Run **Attach local file** to choose one or more files to copy into the configured attachment folder. Run **Insert existing attachment** to search project attachments and insert a relative link to the selected file. Images are embedded.
- **Settings → Attachments** chooses where new files go in each project. The default is **Beside the note**. Choose **In an Attachments subfolder beside the note** to keep note folders tidy, or **In one shared project folder** to select a folder for all new attachments. Existing attachments keep their locations when you change this setting.
- Open **Attachment inspector** from the command palette or **Settings → Attachments**. **Check now** finds unresolved local Markdown and wiki embeds, byte-identical images, and files with no resolved links from scanned Markdown notes. Click a finding to open the source note or attachment. The inspector is read-only and works offline. It defaults to **Manual only**; choose an interval from one minute to one hour to recheck automatically while the project is open. Each project remembers its own schedule.
- Run **Record audio** from the command palette while editing a project note and allow microphone access when prompted. **Stop recording** saves an audio file in the configured attachment folder and adds a playback link at the end of the note. The WebView selects a supported format, with WebM/Opus preferred.
- Use `> [!tip] Title` for a callout. Add `+` or `-` after `[!tip]` to make it foldable and set its initial state. Use `==text==` to highlight and `%%comment%%` to hide comments from the rendered note.
- Add footnotes with `[^name]` and a `[^name]: Footnote text` definition, or write `^[Inline footnote text]`. In Read and Split, click the superscript number to jump to the footnote, then click **↩** to return to the text. In Live Preview, named footnotes also support click-to-jump and return.
- Run **Insert named footnote** to put a reference at the cursor or after the selection and add its definition at the end of the note. Leave the definition empty to reuse an existing one. With the cursor on a named reference or definition, run **Jump between footnote reference and definition**. A definition with several references takes you to the first one.
- End a paragraph with `^block-id` and link to it with `[[Note#^block-id]]`. Embed a whole note with `![[Note]]`, a section with `![[Note#Heading]]`, or a block with `![[Note#^block-id]]`. Previews expand up to three levels of embeds and show a link when an embed is circular or exceeds the preview limit.
- Type `[[` to suggest notes and frontmatter `aliases`. Use `[[Note#` for that note’s headings or `[[#` for headings in the current note. Press **Enter** or **Tab** to insert a suggestion. In a writable project, you can create a missing note from the suggestions or by following its wiki link.
- Run **Insert link from project** to choose a note by name, alias, or path. Choose **Whole note**, **Heading**, or **Block**, then select **Markdown link**, **Wiki link**, or **Wiki embed**. Block results use existing `^block-id` anchors. Selected editor text fills the **Display text** field, which you can edit before inserting.
- Choose **Present slides** in the command palette to present the current Markdown note fullscreen. Separate slides with a top-level `---` on its own line, leaving a blank line before it so Markdown treats it as a separator. Navigate with **←** or **↑** and **→** or **↓**, and press **Esc** to return to the note. Tables and project images display as they do in Read view.
- Run **Export note as HTML** or, where printing is supported, **Export note as PDF** for the note in the focused pane. HTML includes embedded project images. Windows uses a PDF save dialog, and Android uses the system print dialog. Use **Print and export** to print or choose the **Slides** layout. Separate slides with blank lines and a line containing only `---`.
- HTML, PDF, print, and [Project Publish](site/src/content/docs/import-export/publish.md) render inline text styling. Pandoc output varies by format. Plain text keeps the words, and some document formats may omit colors, custom highlights, or font sizes.
- In **Print and export → More formats with Pandoc**, export the current note to Word, OpenDocument, EPUB, PowerPoint, RTF, plain text, Markdown variants, and other markup formats supported by your installation. Install [Pandoc](https://pandoc.org/installing.html) separately, then use **Check again** or **Locate Pandoc…**. Conversion runs locally. Word, OpenDocument, and PowerPoint can use a reference document for styles and layout. PowerPoint uses the same `---` slide separators as presentation mode. Markup outputs may need edits to image references or formatting before reuse.
- When Lode detects Pandoc on desktop, its supported formats appear in the palette and in **Keyboard shortcuts** as commands such as **Export note as Word** and **Export note as EPUB 3**.
- **Ctrl+V** (Mac: **Cmd+V**) converts rich clipboard content to Markdown, turns clearly rectangular tab-separated grids into tables, and saves copied images as local attachments in a project. Paste a web URL over selected words to use them as the link label. **Ctrl+Shift+V** (Mac: **Cmd+Shift+V**) inserts only the clipboard’s plain text. Each paste has its own undo step.
- Right-click in the editor or use the command palette for **Paste as table** (including CSV and single-column data), **Paste as code block**, **Paste as quote**, and **Paste as attachment** (save an available clipboard file instead of importing it). Assign or change their shortcuts in **Settings → Keyboard shortcuts**. The **Open Paste Lab** command is still available for previewing conversions and importing PDFs.
- Under **Settings → Official plugins → Bundled with Lode**, enable **Clean Paste** to normalize whitespace, line endings, and Unicode in pasted Markdown. Lode remembers your choice on this device.
- Install **Dictionary & Thesaurus** on the same page. Right-click a selected word for **Define** or **Find synonyms**, or run **Open lookup panel**. The plugin settings manage offline WordNet dictionaries and the **Lookup** tab. [Dictionary and Wikipedia lookup](site/src/content/docs/settings/plugins.md#look-up-definitions-and-synonyms)
- Run **Import PDF** from the command palette to create a Markdown note in the current note's folder or the project root. Import shows page progress and can be cancelled. You can also choose, drop, or paste a PDF in **Paste Lab**, or paste it directly into a note if the OS and WebView expose the file on the clipboard. The limit is one PDF up to 100 MiB. PDF.js uses heading tags where available and infers headings, paragraphs, and simple lists from the text layout otherwise. Complex layouts and some fonts may need cleanup.
- To start a table, type `|` and the first heading on a blank line. Press **Tab** to add another heading and **Enter** to create the first data row. You can also run **Insert table** from the command palette.
- Click a cell in Live Preview to edit it, and click outside it to finish. **Tab** and **Shift+Tab** move between cells. **Enter** moves down a row and leaves the table from the last row. **Shift+Enter** leaves from any row. Click the **+** below the table to add a row or column, or choose how many to remove from the bottom or right. The command palette also has **Go to next table cell**, **Go to previous table cell**, **Go to next table row**, and **Leave table**.
- Right-click a table and choose **Table actions…** to format it, insert, delete, and move rows or columns, set or reset column alignment, sort, transpose, or copy CSV. In a blank cell, you can fill in the sum or average of the numbers above it.
- Put a formula comment below the table and run **Recalculate table formulas** from a cell. `<!-- TBLFM: @2$3=@2$1*@2$2 -->` multiplies the first two cells of the first data row and writes to its third cell. `@1` is the header row, `@I` is the first data row, and `@>` is the last row. Formulas support `+`, `-`, `*`, `/`, parentheses, and `sum`, `mean`, `min`, `max`, and `count` over ranges such as `@I..@-1` in the destination column. `count` counts numeric cells. Separate assignments with `::` to apply them in order.
- Right-click a note, link, or file for actions. **Settings → Right-click menu** switches between **Simple** editing and navigation actions and **Advanced** actions like formatting, find in note, plain-text paste, copying note links, and showing backlinks.
- Use **Settings → General → Performance** to adjust interface animations, popup blur, note-link hover previews, and smooth navigation scrolling. Lode enables [GPU acceleration](site/src/content/docs/settings/appearance-and-layout.md#gpu-acceleration) by default where supported, with a Canvas 2D fallback for the graph. Changes apply immediately except for the Windows **Hardware acceleration** switch, which requires a restart.
- **Settings → Editor caret** controls the caret shape, blinking, and typing mode. **Insert** toggles between Insert and Overwrite in the editor. Overwrite shows a block caret and replaces existing characters as you type.
- Run **Export project archive** from the command palette in the installed app to save the open project’s notes, attachments, and folder structure as a ZIP.
- Run **Export settings** or **Import settings** from the command palette or Settings. The JSON file includes appearance, note-specific colors, project-specific settings, bookmarks, saved workspaces, and project paths. Import replaces these settings after confirmation.

## Project search

Open **Search** in the project sidebar or press **Ctrl+Shift+F** (**⌘⇧F** on macOS). If text is selected in the editor, the shortcut starts with that selection. Project Search indexes Markdown, JSON Canvas cards, PDF pages, screenshot text, and timestamped `.vtt` and `.srt` transcripts alongside file names and paths. It runs locally with community plugins disabled.

- Open a Markdown excerpt to select it in the note, or a PDF excerpt to open its original page.
- Choose **Set up OCR** in Search or enable OCR in **Paste Lab** to index raster images and PDFs with scanned pages. Search uses the installed language files or a local Tesseract installation. Extracted text is cached on the device.
- Add a UTF-8 `.vtt` or `.srt` next to its recording. For `Interview.wav`, use `Interview.wav.vtt` or `Interview.vtt` if the base name is unique in that folder. Selecting a cue seeks to its timestamp. Standalone transcripts show the timestamp and excerpt in Lode.

| Find | Example |
| --- | --- |
| Words, phrases, and exclusions | `launch (review OR "next steps") -draft` |
| Files, folders, extensions, aliases, and tags | `path:Projects/ file:*.md tag:#work`, `alias:Roadmap`, `ext:pdf` |
| Notes linking to a file | `linksto:"Projects/Roadmap.md" review` |
| Words together in one line, block, or section | `line:(launch date)`, `block:(contact email)`, `section:(risks owners)` |
| Headings and tasks | `heading:Decisions`, `task-todo:invoice`, `task-done:review` |
| YAML property values and ranges | `[status:Active OR Draft] [effort:<5]`, `[due:>=2026-01-01]`, `[owner:null]` |
| Regular expressions and case | `content:/ticket-\d+/i`, `match-case:NASA` |

Results sort by relevance, name, path, number of matches, or file dates. Use the bookmark button to save a keyword query, or copy the matching file links. **Search syntax and options** explains the current query and lets you include hidden folders or collapse excerpts. Markdown edits in Lode enter the index as you type. Use **Refresh search index** after editing a closed note or attachment in another app.

From **Ctrl+K**, run **Search selection** to look up selected text as a phrase. **Search current folder** starts with the active file’s folder and includes its subfolders. For a file at the project root, it searches root-level files. **Search backlinks** starts with a `linksto:` filter for the active note. Both commands add selected text when present. Edit any of these queries in Project Search. **Search titles**, **Search aliases**, **Search tasks**, **Search properties**, and **Search attachments** open Project Search with an example value selected for replacement. These keyword searches work offline.

To look for related ideas, expand **Local semantic search** and choose **Search by meaning**. This mode takes a plain-language query and ranks up to 100 files by passage similarity. It requires Ollama running on this device at `127.0.0.1:11434` and an installed embedding model such as `nomic-embed-text`. Lode sends the query and eligible passages to that local service when you choose this mode. Embeddings stay in memory for the open project.

Embed a live list of results in a note with a fenced `query` block. In Live Preview, Split, and Read, **Open in Search** opens the full results.

````markdown
```query
tag:#work task-todo:invoice
```
````

## Bases and Dataview

Run **Create base** from the command palette, or open an existing **.base** file from Files. **Configure view** changes columns, layout, filters, sort order, grouping, and summaries. **Add view** saves another table, list, or gallery in the same file. Click an editable cell or card property to update the underlying Markdown note. Use **Edit YAML** for nested filter groups, additional summary columns, custom summaries, and other supported settings. [Obsidian Bases syntax](https://obsidian.md/help/bases/syntax)

Search for a Base or view name in **Ctrl+K**. Choose **Open Base** to open the file or **Open Base view** to select a saved view in the focused pane.

Use **Copy embed** to insert a saved view in a note, for example `![[Budget.base#This month]]`. A fenced `base` block can also hold YAML directly. Both render in Live Preview, Split, and Read.

Trusted v10 plugins can provide additional live layouts in **Configure view**. Their options are saved with the view in YAML, and their formula functions are available in filters, calculated columns, and summaries. See the [v10 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v10).

Lode also renders fenced Dataview **TABLE** and **LIST** queries with `FROM`, `WHERE`, `SORT`, `GROUP BY`, and `LIMIT`. These queries can read YAML frontmatter and common `field:: value` inline fields. Edit inline fields in the note source. The expression engine supports arithmetic, comparisons, logic, and a set of string, number, list, date, and file functions. Plugin-provided view types, DataviewJS, and other Dataview query types are outside this compatibility subset. [Dataview query reference](https://blacksmithgu.github.io/obsidian-dataview/queries/structure/)

````markdown
```dataview
TABLE budget, spent, budget - spent AS "Remaining"
FROM "Projects" AND #active
WHERE budget > 0
SORT spent DESC
```
````

Run **Browse project properties** to see each YAML property’s types and which notes use it. Select a property to start a rename or type conversion across the project.

To combine changes, install **Frontmatter Migrations** under **Settings → Official plugins → Bundled** and run **Migrate project frontmatter**. Select a property or choose **Add step**. Steps run from top to bottom, so a conversion after a rename uses the new name. Review the before and after text in **Preview migration** and resolve conflicting names or incompatible values before applying. The preview lists notes skipped because of invalid YAML. Use **Undo last project change** to revert all steps together. Update saved queries that use renamed properties.

Install **Inline Properties** under **Settings → Official plugins → Bundled with Lode** and run **Insert inline property example** from the command palette. Inputs, buttons, values, and progress bars in Live Preview or Reading view use the note’s YAML properties. The [Inline Properties syntax guide](https://docs.lodenotes.com/notes/properties-and-bases/#edit-properties-in-a-note) covers control types and binding to other notes.

## Project-wide changes

- Open **Find and Replace** from the editor toolbar, command palette, or **Ctrl+H** (**⌘⌥F** on macOS). Choose the current note, a folder, or the entire project. You can replace one match or all matches in the current note. For a folder or a project, preview the affected notes and choose which ones to change. Leave the replacement blank to remove matches. File Recovery keeps the previous text of notes changed by a bulk replacement.
- Run **Move selected files**, **Rename files by pattern**, or **Archive files** with files selected in **Files** or with a file open in the focused pane. Review the destinations and resolve collisions before applying. A pattern such as `{n} - {name}` numbers files in path order, using each original name and keeping its extension. Archiving moves the files into the project’s **Archive** folder and creates the folder if needed.
- **Merge note into another note** combines two notes, updates links in Markdown and Canvas, and moves the source to Lode Trash. Identical content appears once when its links have the same destination.
- **Run project health check** finds broken links in Markdown and Canvas, byte-identical attachments, and attachments with no references in the scanned files. Open a source or an attachment from its finding. Use **Repair link**, **Review consolidation** for eligible duplicates, or **Preview archive** for a potentially unused attachment. Review how a file is used before archiving it.
- **Repair broken links** finds missing file targets, headings, and blocks. Choose one broken target and its replacement. The repair applies wherever that target is broken, including Markdown references and Canvas cards.
- **Consolidate duplicate attachments** lets you choose which byte-identical copy to keep. Lode rewrites its Markdown and Canvas references and moves the extra copies to Lode Trash. The scan groups files by extension and skips Canvas, Bases, CSV files, and paired transcript files or recordings.

Use **Review affected files** to inspect each text change before applying. Lode checks the preview against the project again before writing. Run **Undo last project change** or **Redo project change** from the command palette to step through up to ten recorded project replacements, merges, property changes, link repairs, consolidations, or plugin batches. The records stay available after a restart. History checks every affected file before writing and stops if a file has been edited or its original path has been reused. Previous note versions are also available in **File Recovery**.

## Tasks and Planning

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Open **Settings → Official plugins** and install **Tasks and Planning**, then run **Open task planner** from the command palette. The planner works offline and reads Markdown checkboxes across the project. Use **Add task** to save to an existing note or the project’s **Task Inbox.md**.

Run **Create task** to open the task form with the focused note selected when available. **Open Today tasks** and **Open Upcoming tasks** filter by due, scheduled, or start date. **Open Overdue tasks** shows incomplete tasks with a past due date.

- **Inbox** shows open tasks, points out overdue dates, and filters by text or priority. Click a task to edit its dates, priority, or recurrence, or click its note name to jump to the source.
- **Calendar** shows due, scheduled, and start dates. Select a day to see its tasks. **Agenda** lists dated tasks over a 7- or 30-day window.
- **Kanban** moves tasks among **To do**, **In progress**, and **Done**. Drag cards between columns or use each card’s status selector.

Dates, priorities, and recurrence live on the checkbox line. Use emoji fields or inline fields such as `[due:: 2026-12-31]`.

```markdown
- [ ] Review the budget ⏫ 🔁 every month on the last day ⏳ 2026-12-28 📅 2026-12-31
```

Completing a recurring task keeps the completed line and adds the next occurrence. Supported rules include daily, weekday, weekly, monthly, and yearly repeats, intervals such as `every 2 weeks`, and selected weekdays or month days. Add `when done` to count from completion.

Use a fenced `tasks` block in a note for a live project checklist. Live Preview and Reading view show the results. Checking a result updates its original note.

```tasks
not done
is not blocked
due on or before today
sort by due
group by folder
```

Use **Task dependencies** in the task form to assign a unique **Task ID** or enter a comma-separated list of prerequisite IDs. The Inbox can filter blocked tasks. See the [task query reference](site/src/content/docs/workflows/tasks.md#build-a-task-dashboard) for the full list of filters and examples.

## Flashcard Review

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install **Flashcard Review** under **Settings → Official plugins**. Place the cursor on a note line and choose **Turn line into flashcard** from the command palette or right-click menu. A line written as `Question :: Answer` fills in both fields. Edit them before saving, or run the same command on a card line to update it.

Run **Review flashcards**, reveal the answer, and rate your recall. **Again** brings the card back in ten minutes. **Hard** schedules it sooner than **Good**, and **Easy** gives it the longest break. The review dialog shows the next due time when the queue is empty.

Search for **Review flashcards** and a tag in the palette, or choose a **Review tag** in the dialog. The review queue uses cards from notes with that tag.

Cards live in Markdown with a stable ID. Review history stays offline in this app profile for each project. Renaming a note keeps its cards on schedule. Uninstalling the plugin leaves both cards and review history available for reinstalling later.

## Import Inbox

**Platforms:** Windows, Linux, macOS, Android, and iPhone. On mobile, Lode watches folders inside the local project only while the app is active.

Install **Import Inbox** under **Settings → Official plugins**. Open a project and run **Open Import Inbox** from the command palette. Choose a folder inside the project. Use **Choose files** to copy PDFs, HTML, Markdown, text, CSV, TSV, or raster images into it. On desktop, you can also drop files into the folder or onto the inbox. The inbox dialog doesn't have to stay open.

- Use **Conversion rules** to match file types or filename prefixes and choose destination folders, OCR options, and what to save with the note. The first matching rule applies. Enable automatic preparation to send matching files straight to review.
- Before importing, edit the Markdown, extracted metadata, note name, or destination. The first use of OCR may download the selected language. **Retry this file** reruns a failed or canceled conversion, and you can select a different rule first.
- Import Inbox applies the same text cleanup as **Clean Paste** to text files and converted drafts, regardless of the clipboard toggle. Existing Markdown files keep their text as written apart from line endings.
- Import writes the reviewed note and preserves the original file. Lode uses a fingerprint in the imported note to detect byte-identical copies even after they are renamed. Rules and completed imports survive restarts. Uncommitted review edits last for the active project session.

## Reading Highlight Sync

**Platforms:** Windows, Linux, macOS, Android, and iPhone. On mobile, the export must be inside the local project, and Lode doesn't import while suspended.

Install **Reading Highlight Sync** under **Settings → Official plugins**. Open a project, run **Open Reading Highlight Sync** from the command palette, and choose an export folder inside that project. Export highlights as **JSON** in KOReader and save or copy the export directly into that folder. KOReader still needs to produce the export; Lode doesn’t connect to your reader.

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

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install **Visual Workspace** from **Settings → Official plugins**. It loads from the app and works offline. If you previously installed Graph Exploration, Visual Workspace is enabled automatically and keeps your graph color groups.

- **Canvas editor:** Run **New canvas** from the command palette or open a `.canvas` file from **Files** and choose **Edit canvas**. Add Markdown, project-file, or web-link cards and groups. Drag cards to move them, drag the corner to resize them, and use **Connect card** to connect two cards. The inspector edits labels, connector endpoints, arrows, colors, and geometry. Choose **Save canvas** to write the file. Moving a group also moves its contained cards.
- **Canvas previews:** Drag to pan, scroll to zoom, or choose **Fit**. Open file cards in Lode or reveal local images with **Show image**. Choose **Copy embed link** and paste it into a note, or type `![[My canvas.canvas]]`. Live Preview and Read display the saved canvas inline with an **Open canvas** button.
- **Canvas commands:** Search for the Canvas name and choose **Open Canvas**. With a Markdown note focused, choose **Add note to Canvas** and the Canvas name. Lode opens the Canvas editor with a file card for the note. Use **Save canvas** to keep the card.
- **Graphs.** Run **Open project graph** for the project overview or **Open local graph map** with a note open. Filter by name or path, include tags and attachments, or show or hide orphan nodes. Select a node to inspect its connections, open its file, or explore nearby nodes. In the local graph, set **Hops** to choose how far to follow links. Use **Color groups** to color notes that match Project Search queries. Approved v10 plugins can also color nodes and add choices to **Graph layout**.
- **Property board:** Run **Open note property board** and choose a YAML property such as `status`. For example, a note with `status: In progress` in its frontmatter appears in **In progress**. Open a card and use **Edit note properties** to move it to another column.

## Project Git

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

Install **Project Git** under **Settings → Official plugins** in Lode Desktop. With Git available on your PATH, open a project and run **Open Project Git** from the command palette. Open an existing repository at its root or choose **Initialize Git** for a new project.

Use **Changes** to review diffs for saved files, stage or unstage individual files, and commit the staged changes. Git uses your configured author name and email. Use **History** to browse commits reachable from the current branch and inspect their files. For a merge commit, the diff is relative to its first parent. These actions work offline.

Use **Open Git diff for current note** to inspect working or staged changes for the focused note. Use **Open Git history for current note** to find commits for its current path on the checked-out branch. In builds with Lode Sync, **Open Sync status** opens Sync for the current project.

To sync, configure a remote upstream and credentials in Git first. Project Git supports a single HTTPS or SSH URL for both fetching and pushing. With a clean working tree, choose **Sync** and review the destination. Lode fetches the upstream branch and fast-forwards the local branch or pushes your local commits. If the histories have diverged, reconcile them in Git and refresh the panel.

Project Git works with regular checkouts. Use Git directly for linked worktrees, repositories requiring custom local Git helpers, hooks, or signed commits. File Recovery continues to keep local copies separately from Git history.

## Project Publish

**Platforms:** Windows, Linux, and macOS export a site folder. Android and iPhone export a ZIP.

Install **Project Publish** under **Settings → Official plugins**. Open a local project and run **Publish project as website** from the command palette. Select the Markdown notes to include and review the list and referenced images. On desktop, choose a parent folder for the export. On Android and iPhone, choose **Export website ZIP** and unzip the result before browsing or deploying the site.

Run **Open Publish preview for current note** to prepare the export review with just the focused Markdown note selected. You can review included files and images before choosing whether to export.

Open the exported **index.html** to browse and search offline. To publish it online, deploy the entire export folder to your static host. Each export creates a fresh folder. For updates, deploy the fresh folder as a complete replacement so removed pages also disappear from the hosted site.

The site includes full-text search, backlinks, heading and block links, and published-note embeds. Notes marked `publish: false` have their content excluded from the site and search index. References to excluded notes display as text. Referenced raster images can be included in the export.

## Offline Charts

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

1. Open **Settings → Official plugins** and click **Install** on **Offline Charts**. The plugin loads from the app and works without internet access.
2. In an editable note, select a Markdown table or place the cursor in it, then run **Create offline chart** from the command palette. To use a CSV instead, choose **Local CSV** and enter a path in the open project, such as `Data/spending.csv`. CSVs must be UTF-8, comma-separated, and have a header row.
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

## Project Terminal

[Project Terminal](https://docs.lodenotes.com/settings/plugins/#project-terminal) is an upcoming official desktop plugin that opens a shell in your project folder.

## Plugin SDK

Downloadable plugins run on Windows, Linux, and macOS. Sandboxed packages from v4 and trusted packages from v9 can also declare support for Android and iPhone. See the [compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/).

Sandboxed v12 editor commands can read the current Markdown buffer with `editor:read` and change text and selections in one undoable step with `editor:write`. Review or revoke these grants in **Installed → Project access**.

Trusted v13 plugins can add context-aware commands and menus, interactive settings and dialogs, editor suggestions, and custom tabs that retain state when you switch between them. Look for plugin settings under **Installed → Settings**. See the [plugin compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/).

Sandboxed v14 plugins can follow project links, locate Markdown headings, blocks, and embeds, and react to changes in the project. Structured frontmatter edits made through v14 appear in the project’s undo history. See the [v14 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v14).

V15 plugins can add inline directives that contain formatted Markdown. Trusted plugins can customize their rendered HTML and add behavior to Reading view, Live Preview widgets, and nested note embeds. See the [v15 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v15).

Check **Settings → Official plugins → Browse official** for compatible catalog packages. [Downloadable official plugins](site/src/content/docs/settings/plugins.md#downloadable-official-plugins) lists plugin guides and release requirements. To try an API v15 `.lode-plugin` package you already have, turn on **Settings → Community plugins** and choose **Install from file**. Use the toggle in **Installed** to enable the plugin for the open project. **Remove** uninstalls it from the profile.

Installed packages are shared by projects in the local app profile (`Lode-data/plugins/` for portable Windows). Access is granted per project. A plugin with configurable options has a **Settings** button. Its preferences apply to every project where it is enabled in that profile. Sandboxed commands may ask to read, open, or create Markdown notes. Paste transforms receive the clipboard text, its source type, and their own settings. Plugins that need no online services work offline after installation. Lode keeps the previous version for rollback. Quit Lode and relaunch with `--safe-mode` to temporarily disable downloaded plugins.

With trusted API v11, plugins can ask to read an external folder during the current Android or iPhone session or store credentials in the device credential store. Windows plugins can ask to schedule a task that opens Lode for the approved project. Desktop CLI and system links show a confirmation before the plugin handles them. Enable these capabilities individually under **Installed → Project access**. See the [v11 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v11).

**Authors:** [Copy the GitHub starter](../templates/github-plugin) into a repository. It includes example hooks, SDK types, tests, and packaging. Pull requests build a test package; version tags publish it as a GitHub release. [Submit your listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) to appear in the store.

**Catalog maintainers:** Set up a [static GitHub catalog](../templates/github-catalog). To use it instead of the default community store, set `LODE_PLUGIN_CATALOG_REPO` to its `owner/repo` at build time or enter it under **Catalog source**.

**Lode AI (source available):** The [plugin repository](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) has instructions for building and testing it locally. It adds **Ask AI…** to the command palette and note menu. Review the context before sending it to your chosen provider.

Enabled plugins can add custom settings pages, dialogs, attachment viewers, file-tree commands, Markdown syntax, Bases views, graph panels, and automation. Durable jobs resume when you reopen the project. Trusted API v6 plugins can also customize the desktop interface, mount folders you select, and request confirmed permanent deletion. Review capabilities and HTTPS origins in **Installed → Project access**. Background writes, processes, network access, and trusted app access require opt-in. Grant trusted access again for each new release. Catalog installs can select compatible versions across participating catalogs. Updates are planned together so plugins and their providers can advance in one operation. In **Installed**, check for updates or opt into automatic catalog updates. See the [Plugin SDK](../packages/plugin-sdk/README.md) or the [Obsidian plugin migration guide](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/).

The SDK types are in `packages/plugin-sdk` and can be packed locally:

```powershell
npm pack --workspace @lode/plugin-sdk
```

## Windows smoke check

1. Launch Lode and run **Open sample project** if the sample is closed. Follow a wiki link, check Backlinks, and search for `clipboard` to find a text match.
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
18. Install **Visual Workspace**. Open a `.canvas` with Markdown cards, groups, and linked files in a disposable project. Verify pan, zoom, Fit, reload, and opening a file card. Open the project graph and the local graph map, select a node, then choose **Open note**. Give some notes `status` properties and check their board columns. Uninstall the plugin and verify `.canvas` files still open as attachments. Run `npm run check:visual-workspace` and `npm run check:visual-workspace-browser` for automated tests.

## Release milestones

Windows is the first build and test target. See [platform compatibility](platform-compatibility.md) for Linux, macOS, and mobile status.

The [Lode Sync guide](lode-sync.md) covers the Windows preview and current limits.

Use the same Windows machine and a copy of the same note folder for Lode and Obsidian when establishing a performance baseline. Record installer bytes, cold startup to a usable note, idle memory for the whole process tree, and rich-paste latency through the completed editor update. Record the app versions and clipboard input and repeat the measurements before tuning.

See the [on-demand feature size audit](on-demand-features.md) for candidates to move out of the base install.
