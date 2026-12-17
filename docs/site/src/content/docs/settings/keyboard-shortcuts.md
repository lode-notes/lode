---
title: Lode keyboard shortcuts and the command palette
description: Default Lode shortcuts for Windows, Linux, and macOS. Change bindings or enable Vim-style editing.
sidebar:
  label: Keyboard shortcuts
---

In the command palette, type `>` to filter to commands or `#` to find headings in the current note. Use the arrow keys to highlight a result and **Enter** to open or run it. Choose **Open tabs**, **Recently closed tabs**, **Recent files**, **Folders**, **Attachments**, **Tags**, **Saved searches**, or **Projects** to narrow the results. Exact titles, shorthand such as `ptm` for **Paste to Markdown**, YAML aliases, and path segments like `Writing/Paste` all work. Recent files and commands break ties.

Type `##` or choose **Project headings** to jump to a heading in any indexed note. From **All**, type `@` to search the active note’s headings, inline tags, links, embeds, and callouts. To search another note’s symbols, highlight it and press **Alt+Right** or choose **Search note symbols**. **Alt+Left** or **Back to results** returns to the original search. Choose **Linked notes** to find notes that link to or from the active note.

Choose **Commands** and pick a category to browse. Unavailable commands show what they need, such as an open project, an editable note, or an installed plugin.

Search for **Export project archive**, **Export settings**, or **Import settings** for local backups and transfers. Search for **Open journal note by date**, the append commands, or a template name to work with notes from the palette. [Projects and backups](../start/projects.md#back-up-notes-and-preferences-separately) · [Templates and journal](../notes/templates-and-journal.md)

Use the arrow keys or select the ellipsis beside a result to show its options. Choose **Pin command** to keep it at the top of the palette. With an empty search, the palette shows pinned commands first, followed by recent commands. Highlight a pin and use **Move up**, **Move down**, or **Unpin command**. **Repeat last command** runs the most recent command again when it can run in the focused pane or selection. Lode stores pins and history locally.

Choose **Create named command** on a saved search, specific template, workspace in the open project, or available plugin action. Enter a name, optionally pin it, and save. Choose **Assign shortcut** on the resulting command to bind it. Search by name or browse **Named commands** to run, rename, or remove it. Lode stores named commands in the local profile and checks the original action’s availability each time.

For notes, headings, and file bookmarks, choose a destination from **Open in** and select **Open**. Use **Current tab** to replace an unpinned tab, **New tab** to open or switch to the file’s tab, or **Background tab** to stay in the current tab. **Other pane** opens a split if needed. **New window** is available in Lode Desktop and the browser sample.

Highlight a file to see an excerpt or preview supported images, audio, video, and previously indexed PDF text. The footer offers **Rename**, **Move**, **Bookmark**, **Copy link**, and **Reveal in Files** where applicable. The rename and move dialogs return to your original scope and query after you submit or cancel.

Choose **Select results** and click files, or press **Shift+Enter** to select the highlighted file. While selecting, use **Enter** to check or uncheck a result. The selection carries across searches and scopes. Use **Open selected** or **Copy links**. In a local project, **Move selected**, **Rename by pattern**, and **Archive selected** preview the destination paths. [Batch file actions](../start/projects.md#move-rename-or-archive-selected-files)

Use **Copy note link** or **Copy project-relative path** to copy a reference to the active note or file. **Open current file in other pane** creates a split when needed and keeps the original pane open. While editing, you can also run **Find in note**, **Undo**, **Redo**, the fold and unfold commands, **Delete line**, and **Toggle overwrite**.

The palette can copy selected Markdown to another note, add properties to the active note, and start an editable Project Search from a selection, folder, or backlinks. [Selection commands](../notes/editing.md#copy-selected-markdown-to-another-note) · [Properties](../notes/properties-and-bases.md#add-or-copy-properties) · [Search commands](../notes/search.md#start-a-search-from-the-command-palette)

Run **New tab** and choose a file. Use **Go to tab 1**, **Go to tab 2**, and so on in the focused pane, or **Search open tabs** to search both panes. Use **Move tab left** and **Move tab right** to reorder within the pinned or unpinned group. **Close other tabs**, **Close tabs to the right**, and **Close unpinned tabs** preserve pinned tabs and affect only the focused pane. Use **Browse recently closed tabs** to reopen a file in its previous pane.

Run **Open recently opened files** to search the current workspace’s tab history, or **Open recently edited files** to find project files by their last modification time. Both are also available as palette scopes, **Recent files** and **Recently edited**.

Search for **Rename tag across project** to choose a tag or **Save current workspace** to name a layout. Choose **Projects** to find and open a project or saved workspace by name. For the focused pane, search for **File Recovery for current note**, **Reload note from disk**, **Export note as HTML**, **Export note as PDF**, or the available attachment actions. The palette also includes [commands for selected text, headings, and tasks](../notes/editing.md#edit-text-headings-and-tasks-from-the-palette).

Run **Insert link from project** to pick a note, heading, or block. Use **Attach local file** or **Insert existing attachment** to add a file to the active note. Date, time, footnote, and table of contents commands are listed in the editing guide. [Editing commands](../notes/editing.md#edit-text-headings-and-tasks-from-the-palette)

![Typing >switch to split selects Switch to Split in the Commands tab.](../../../assets/screenshots/command-palette.webp)

## Default bindings

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Open the command palette | Ctrl+K | ⌘K |
| Go straight to commands | Ctrl+P or Ctrl+Shift+P | ⌘P or ⌘⇧P |
| Search the project | Ctrl+Shift+F | ⌘⇧F |
| Save note | Ctrl+S | ⌘S |
| Open Quick capture | Ctrl+Shift+Enter | ⌘⇧Enter |
| Toggle fullscreen | F11 | F11 |
| Toggle distraction-free mode | Ctrl+Shift+D | ⌘⇧D |
| Reopen closed tab | Ctrl+Shift+T | ⌘⇧T |
| Switch note tab | Ctrl+Tab | Control+Tab |
| Next note tab | Ctrl+Page Down | ⌘Page Down |
| Previous note tab | Ctrl+Shift+Tab or Ctrl+Page Up | Control+Shift+Tab or ⌘Page Up |
| Focus the other split pane | Alt+Q | Option+Q |
| Scroll note a page | Alt+Page Up or Alt+Page Down | Option+Page Up or Option+Page Down |
| Scroll to top or bottom of note | Alt+Home or Alt+End | Option+Home or Option+End |
| Find in the current note | Ctrl+F | ⌘F |
| Undo | Ctrl+Z | ⌘Z |
| Redo | Ctrl+Y or Ctrl+Shift+Z | ⌘⇧Z or ⌘Y |
| Fold or unfold section | Ctrl+Shift+[ or Ctrl+Shift+] | ⌘⌥[ or ⌘⌥] |
| Fold or unfold all sections | Ctrl+Alt+[ or Ctrl+Alt+] | Control+Option+[ or Control+Option+] |
| Delete line | Ctrl+Shift+K | ⌘⇧K |
| Set heading level 1–6 on the current or selected lines | Ctrl+1 through Ctrl+6 | ⌘1 through ⌘6 |
| Insert emoji | Ctrl+Shift+. | ⌘⇧. |
| Paste without formatting | Ctrl+Shift+V | ⌘⇧V |
| Toggle overwrite | Insert | Insert |

## Change a binding

Highlight a palette command, choose **Assign shortcut** or **Change shortcut**, and press the new keys. Lode names any conflicting action. Installed plugin commands and panels can receive shortcuts when the plugin is allowed in the active project. Detected Pandoc formats can also receive shortcuts on desktop.

In **Settings → Keyboard shortcuts**, search by action, plugin name, or key. Use **Change** to assign a binding, **Clear** to remove it, and **Reset** to restore the default for that action. **Reset shortcuts** restores defaults for the whole profile. Commands such as **Insert inline property example** and **Show note relationships** can receive keys there even when a bundled feature is turned off. They run once the feature is available in the current note or project.

**Switch note tab** defaults to the two most recently used tabs in the focused pane. Set **Switch note tab behavior** to cycle through all tabs instead.

## Contextual shortcuts

The same search lists keys that apply inside a particular editor, panel, or dialog. Use **Option** for **Alt** on macOS. In the list below, **Mod** means **Ctrl** on Windows or Linux and **Command** on macOS.

| Where | Keys |
| --- | --- |
| Command palette | **↑/↓** and **Enter** to choose a result. **Shift+Enter** starts file selection. **Alt+Right/Left** opens note symbols or goes back. |
| Emoji picker | **↑/↓** selects a result. **Enter** inserts it. |
| Markdown lists | **Tab/Shift+Tab** nests or unnests a branch. **Enter/Shift+Enter** edits list structure. **Mod+A** selects the item text, then its list. **Home** goes to the start of the item text. **Shift+Home** selects to that point. **Mod+↑/↓** folds or unfolds a branch. **Mod+Shift+↑/↓** moves it among siblings. |
| Markdown tables | **Tab/Shift+Tab** moves between cells. **Enter** moves down a row and leaves the table from the last row. **Shift+Enter** leaves from any row. |
| Outline | Focus a heading and press **Alt+↑/↓** to move its section. |
| Tab strip | **←/→** moves focus. **Home/End** focuses the first or last tab. |
| Bases tables | **Arrow keys** move between cells. **Home/End** moves within the row. Hold **Shift** with the arrow keys to select a range. **Enter** opens a cell action. |
| Slides | **Arrow keys** change slides. **Esc** ends the presentation. |
| Appearance | **Mod+Shift+F12** pauses custom themes and CSS snippets. |
| Distraction-free mode | **Esc** returns to the previous layout. |
| Project Terminal | **Shift+Esc** closes the terminal dialog when a compatible release is available. |

Trusted desktop plugins can register contextual shortcuts for the workspace, editor, Reading view, Files, or a custom plugin view. Those registered in the current project appear with the plugin’s name under **Contextual shortcuts**. App command bindings take priority over these keys.

## Enable Vim-style editing

Turn on **Vim-style editing** in **Keyboard shortcuts**. Normal mode supports `hjkl`, `w`, `b`, `gg`, `G`, `dd`, `u`, and other basic Vim commands. Press `i` or `a` for Insert mode and **Esc** to return.
