---
title: Lode keyboard shortcuts and the command palette
description: Default Lode shortcuts for Windows, Linux, and macOS. Change bindings or enable Vim-style editing.
sidebar:
  label: Keyboard shortcuts
---

Press **Ctrl+K** (**⌘K** on macOS). Type a title, alias, path, note excerpt, or shorthand such as `ptm` for **Paste to Markdown**. Use the arrow keys and **Enter**.

**All** is the default tab. It searches across the other tabs and groups the matches by type. Choose **Show more results** to reveal more matches, or select a tab to narrow the search.

| To find | Use |
| --- | --- |
| Commands | `>` or **Commands**. Categories group related actions. Unavailable results explain their requirements. |
| Headings | `#` for the current note, `##` for the project |
| Note symbols | `@` for headings, tags, links, embeds, and callouts. On another note result, press **Alt+Right** to search its symbols or **Alt+Left** to go back. |
| Links, recent files, or a saved query | **Linked notes**, **Recent files**, **Recently edited**, or **Saved searches** |
| Tabs and projects | **Open tabs**, **Recently closed tabs**, or **Projects** for projects and saved workspaces |
| Other files and tags | **Folders**, **Attachments**, or **Tags** |

Open the ellipsis on a result to see its actions.

- **Commands:** Choose **Pin command** to keep it above recent commands in the empty palette. Use **Move up**, **Move down**, or **Unpin command** to manage pins. **Repeat last command** runs the most recent command when available.
- **Named commands:** Choose **Create named command** on a saved search, specific template, saved workspace, or available plugin action. Find it by name or under **Named commands** to run, rename, remove, or assign a shortcut.
- **Files:** Preview a result or use **Rename**, **Move**, **Bookmark**, **Copy link**, or **Reveal in Files** where offered. **Open in** can use the current tab, a new or background tab, the other pane, or a new window on desktop.
- **Selection:** Choose **Select results** or press **Shift+Enter**. Use **Enter** to toggle a file. The selection survives scope and query changes. Open the selection, copy its links, or preview [batch file actions](../start/projects.md#move-rename-or-archive-selected-files).

Run **Bookmark current file** or **Bookmark block under cursor**, use the bookmark button beside an Outline heading, or bookmark a search. A block bookmark adds a Markdown block ID if needed. Open or remove items under **Bookmarks** in the project sidebar. Use **New group** and the group selector to organize them. Removing a group moves its items to **Ungrouped**.

Use **Go to tab 1**, **Go to tab 2**, and so on to jump within the focused pane. **Move tab left** and **Move tab right** reorder within the pinned or unpinned group. **Close other tabs**, **Close tabs to the right**, and **Close unpinned tabs** preserve pinned tabs in that pane. Run **Search open tabs** to look across panes or **Browse recently closed tabs** to reopen a file in its previous pane.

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
| Choose a pane layout | Alt+Shift+Q | Option+Shift+Q |
| Focus the other split pane | Alt+Q | Option+Q |
| Focus a note pane in a direction | Alt+↑/↓/←/→ | Option+↑/↓/←/→ |
| Focus an existing note pane by number | Alt+1 through Alt+8 | Option+1 through Option+8 |
| Scroll note a page | Alt+Page Up or Alt+Page Down | Option+Page Up or Option+Page Down |
| Scroll to top or bottom of note | Alt+Home or Alt+End | Option+Home or Option+End |
| Find in the current note | Ctrl+F | ⌘F |
| Find and Replace | Ctrl+H | ⌘⌥F |
| Undo | Ctrl+Z | ⌘Z |
| Redo | Ctrl+Y or Ctrl+Shift+Z | ⌘⇧Z or ⌘Y |
| Fold or unfold section | Ctrl+Shift+[ or Ctrl+Shift+] | ⌘⌥[ or ⌘⌥] |
| Fold or unfold all sections | Ctrl+Alt+[ or Ctrl+Alt+] | Control+Option+[ or Control+Option+] |
| Delete line | Ctrl+Shift+K | ⌘⇧K |
| Set heading level 1–6 on the current or selected lines | Ctrl+1 through Ctrl+6 | ⌘1 through ⌘6 |
| Insert emoji | Ctrl+Shift+. | ⌘⇧. |
| Add footnote | Ctrl+Alt+Shift+F | ⌘⌥⇧F |
| Paste without formatting | Ctrl+Shift+V | ⌘⇧V |
| Toggle overwrite | Insert | Insert |

### Format selected text

In **Source** or **Live Preview**, select text and press a formatting shortcut. Leading and trailing whitespace stays outside the Markdown markers. For example, pressing **Ctrl+B** (**⌘B** on macOS) with `word ` selected gives `**word** `. Press the same formatting shortcut again to remove the markers.

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Bold | Ctrl+B | ⌘B |
| Italic | Ctrl+I | ⌘I |
| Strikethrough | Ctrl+Shift+X | ⌘⇧X |
| Highlight | Ctrl+Shift+H | ⌘⇧H |
| Inline code | Ctrl+Shift+Backtick | ⌘⇧Backtick |
| Markdown comment | Ctrl+/ | ⌘/ |
| Markdown link | Ctrl+Alt+K | ⌘⌥K |
| Wiki link | Ctrl+Alt+L | ⌘⌥L |

The link shortcuts use the selection as the Markdown link label or wiki link target. For a Markdown link, type the destination after `https://`. Search for any action in **Settings → Keyboard shortcuts** to change its binding.

## Change a binding

With the **Panes** menu open, press **1** for one pane, **2** for side by side, **3** for top and bottom, or **4** for a grid. You can also use the arrow keys and **Enter**. Assign keys to **Use one note pane**, **Split right**, **Split down**, **Use four note panes**, or **Close focused pane** to run them directly.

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

Turn on **Vim-style editing** in **Keyboard shortcuts** to use Vim in Source and Live Preview. The editor supports counts and operators such as `3dw`, text objects such as `ciw`, character searches such as `f` and `t`, marks, registers, macros, and repeat with `.`. Press `i` for Insert, `R` for Replace, `v` for Visual, `V` for Visual Line, or `Ctrl+v` for Visual Block. Press **Esc** to return to Normal mode.

In Normal and Visual mode, `Ctrl+f`, `Ctrl+p`, and `Ctrl+y` use Vim's bindings. Use `/` to search the note in Normal mode, or `Ctrl+Shift+p` to open Lode's command palette on Windows and Linux.

Turn on **Use system clipboard for Vim** to copy text to other apps with yanks such as `yy`, `yiw`, or Visual-mode `y`. Use `p` or `P` to put text copied from another app. Deletes still go to Vim's unnamed register. Use `""p` to put text from that register after a command such as `dd`.

Add one mapping per line under **Custom Vim bindings**, then select **Save Vim mappings**.

```vim
inoremap jk <Esc>
nnoremap <C-j> 5j
vnoremap H ^
onoremap Q iw
```

Use `<Nop>` as the destination to disable a binding in that mode. Delete a line and save to restore its default. Custom bindings apply in the Markdown editor and are saved with your keyboard preferences.

To bring in mappings from a local `.vimrc` or `init.vim`, select **Import vimrc**. The supported mappings replace the draft under **Custom Vim bindings**; your saved bindings change only when you select **Save Vim mappings**. Open **Skipped vimrc lines** to see what was left out and where it appeared in the file.

Import accepts the non-recursive forms above, `xnoremap` for Visual, and `noremap` for Normal, Visual, and operator-pending modes. It accepts `<silent>` and simple single-key `mapleader` and `maplocalleader` assignments. Later definitions of the same key in a mode take precedence. The Vim engine can run a shorter binding before a longer sequence completes. For example, Space is already a motion outside Insert mode, so import skips longer sequences starting with Space. Recursive mappings, `set` options, plugin mappings, and Vimscript are skipped. Configure the system clipboard using Lode’s Vim clipboard toggle.

On a compatible desktop build, enable the [Code Block Navigation plugin](https://github.com/lode-notes/official-plugins/tree/main/lode-code-block-navigation) for your project to navigate functions and syntax blocks in JavaScript, JSX, TypeScript, TSX, Python, and Rust fences. It also adds Markdown heading and section motions, a code outline, breadcrumbs, folding, and optional inline syntax diagnostics. In the plugin’s settings, you can hide breadcrumbs or the function and class fold controls without disabling the motions.

With the plugin enabled, you can use a plugin motion or text object as the mapping destination. For example, `nnoremap Q ]F` jumps to the next function end and `onoremap Q if` lets you use `dQ` to delete the enclosing function body.

Outside fenced code, `[m` and `]m` keep their built-in Vim behavior of jumping between opening braces.
