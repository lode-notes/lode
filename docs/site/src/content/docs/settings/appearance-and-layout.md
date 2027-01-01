---
title: Themes, typography, and layout
description: Install Lode community themes, customize Markdown typography and CSS, arrange split panes, and save project workspaces.
sidebar:
  label: Appearance and layout
---

Choose a theme in **Appearance → Themes**. Use **Colors** for per-theme adjustments or the palette button beside a heading for a local override per color mode. **Typography** controls interface, note, heading, and source fonts and line spacing.

## Browse community themes

In **Appearance → Themes**, open **Browse community themes** to search the catalog. **Sanitized** themes change Lode’s colors. **Advanced** themes can restyle the full interface and ask for approval for each release you download. Choose **Use theme** under **Installed CSS themes** to apply a downloaded theme. Return to the catalog to check for updates. Installed themes work offline.

## Customize typography

In **Appearance → Typography**, use **Interface size** to scale interface labels, icons, and controls. Use **Note text size** for Live Preview and Read, and **Code and source size** for Source view.

Turn on **Show line numbers** in **Typography → Editor**. Line numbers are off by default. Set smart punctuation in **Typography → As you type**. Press **Backspace** immediately after a substitution to keep the original characters. Use **Export palette** and **Import palette** to transfer color and typography presets.

## Project icons

Right-click a file, folder, or open tab and choose **Customize icon**. Choose an outline icon or enter one emoji. Outline icons accept a custom color. A folder icon can also be the default for items inside it.

In **Tags**, right-click a tag and choose **Customize icon for tagged notes**. The icon applies to notes with that tag or a nested tag. For example, `#research` includes `#research/sources`. To clear the rule, open the same picker and choose **Remove assignment**.

Icons appear in the file explorer, tabs, and note titles. Assignments made through the picker are stored in the local Lode profile for that project. To carry an icon with a Markdown note, add the `icon` property with an emoji or an icon name such as `book`, `star`, or `target`. Add `icon-color` with a quoted hex color for an outline icon. Lode uses the first available icon: direct assignment, note property, tag rule, then nearest folder default. Deeper tags win, with alphabetical order breaking ties.

## Hide a note in Files

Right-click a note in **Files** and choose **Hide note**. You can still find it in Project Search, open it from the command palette, or follow links to it. Choose **Show hidden items** in Files to see it again, then right-click and choose **Unhide note** to restore it permanently.

## Add CSS snippets

Open **Appearance → Themes → CSS snippets**, then choose **New snippet** to paste CSS or **Import snippet** to load a local file. Use each snippet’s checkbox to enable or pause it. The arrow buttons change the application order. Snippets load after the active theme and its appearance values, followed by shared Style settings.

Open **Appearance → Style settings** to adjust note typography, page dimensions, workspace controls, file rows, and colors across themes. Changes apply immediately in both color modes. Use the undo button beside a control to inherit the current theme’s value, or choose **Use theme defaults** to clear all shared overrides.

Enter a name and choose **Save new preset** to save a combination. Select a preset to apply, update, or delete it. A full settings backup includes the shared overrides and saved presets. **Switchyard** and **Folio** are built-in themes with dark and light variants.

Installed CSS themes and enabled snippets can also supply their own controls. Their **Reset all**, **Export preset**, and **Import preset** actions apply to that stylesheet’s controls.

## Arrange the editor and sidebars

On desktop, open **Layout** in the top right to dock or hide sidebars, set reading width, or set how the source and preview are arranged. Under **Note view**, choose **Source and preview** to edit and preview the same note together in one pane. **Status bar** sets how much detail to show. **Toolbars** sets which toolbars are visible. **Writing controls** toggles line numbers and typewriter mode. Resize a divider by dragging it or using the arrow keys while it's focused.

Select text in the editor or Read view to see the selection’s word count, character count, and reading time in the status bar. Choose **Detailed** under **Layout → Status bar** to customize note-level character, line, and sentence counts. Turn on **Word counts in Outline** under **Layout → Sidebars** for section totals, including subheadings. Click the status bar’s word count or run **Project writing statistics** to count all Markdown notes in the project, including unsaved edits.

Use **Panes** in the top right to show one pane, two side by side, two top and bottom, or a four-pane grid. Each pane keeps its open notes in a single tab row. Split panes have numbered tab bars. Open its tab menu and choose **Move current tab** to move the selected note. Closing a pane keeps its tabs open in a remaining pane.

In the command palette, highlight a note, heading, or file bookmark and use **Open in → Other pane** to compare it with the current note. Choose **Open in → Background tab** to keep reading while you queue up another file, or **Open in → New window** to open the result separately on desktop. **Split right**, **Split down**, and **Duplicate tab into split** can also create a second pane.

The focused pane has an accent-colored outline. Press **Alt** and an arrow key (**Option** on macOS) to focus a pane in that direction, or **Alt+1** through **Alt+8** to jump to an existing pane by number.

Open a pane’s tab menu with the down chevron. Under **Pane sidebars**, set **Left sidebar (Files)** and **Right sidebar (Outline)** to **Show**, **Auto-hide**, or **Hide**. The left sidebar can open a file directly in that pane. The right sidebar follows that pane’s note. Save the workspace to reuse these settings.

Run **Toggle focus mode** to show the active note pane and hide the sidebars, formatting toolbar, tool rail, and status bar. Run it again or choose **Leave focus mode** to restore the layout. **Toggle reading width** cycles through narrow, standard, and wide for Live Preview and Read. Run **Focus editor** from an editing view, **Focus project tree** to reach **Files**, or **Focus note sidebar** to reach its current tab.

Under **Layout → Writing controls**, **Writing focus** can dim text outside the current sentence or paragraph. For full-screen writing with **Typewriter mode** enabled, **Layout → Distraction-free mode** controls which lines stay at full opacity and how many more fade out as you scroll. See [Write without distractions](../notes/editing.md#write-without-distractions) for the shortcut and controls.

## Add or hide toolbar buttons

Run **Manage custom buttons**, or right-click the top bar, tool rail, or status bar and choose **Custom buttons…**. Pick a command and location, enter an optional label, and choose **Add button**. Use **Saved button** to edit or remove it later.

Right-click a bar to toggle its buttons. The formatting toolbar menu can hide **Insert**. Button settings apply across workspaces in the same app profile.

## Save a workspace for the project

Run **Save current workspace** from the command palette and enter a name to save tabs, panes, views, and sidebar settings. Save under the same name to update it. Search for **Load workspace** and the saved name to reopen the layout for this project. To move layouts to another computer, [export your settings](../start/projects.md#move-a-project-to-another-computer).

## GPU acceleration

Lode uses GPU acceleration by default when your device and system webview support it. Open **Settings → General → Performance** to change these options:

- **Hardware acceleration** (Windows) lets WebView2 use the GPU for the interface and scrolling. Turn it off to use software rendering, then restart Lode to apply the change. On other platforms, the system webview manages interface acceleration.
- **Accelerate graph rendering** uses WebGL for [Visual Workspace graphs](../workflows/visual-workspace.md#explore-connections-with-the-graph). The graph switches to Canvas 2D if WebGL is unavailable or stops working.
- **Accelerate Canvas pan and zoom** lets the webview composite the board as a layer in full-size Canvas previews.

Markdown parsing and editing run on the CPU. Turn on **Smooth navigation scrolling** to animate jumps in Reading view and sidebars, even when your system has reduced motion enabled.

## Pause custom CSS

Press **Ctrl+Shift+F12** (**⌘⇧F12** on macOS) to pause custom themes and snippets. Choose **Resume custom styles** under **Appearance → Themes** to restore them. To build a theme, see the [theme authoring guide](https://github.com/lode-notes/lode/blob/main/docs/theme-authoring.md).
