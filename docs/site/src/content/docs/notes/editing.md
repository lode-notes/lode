---
title: Markdown editor views and formatting
description: Edit Markdown in Live Preview, Source, Split, or the distraction-free editor. Use typewriter scrolling and slash commands.
sidebar:
  label: Editing and Markdown
---

Switch views from the note view button, **Layout**, or the command palette. Lode starts in **Live Preview**. Editing views autosave to the same Markdown file.

| View | Use it to |
| --- | --- |
| **Live Preview** | Edit formatted Markdown. The active line shows its source, and links reveal their syntax at the caret. Click a formatted block to edit it. |
| **Source** | Edit raw Markdown, including frontmatter and comments. |
| **Split** | See source and preview side by side or stacked. |
| **Read** | Read the rendered note. Task checkboxes still work. |

![Split view: raw Markdown on the left and the same heading, bold text, and checkboxes rendered on the right.](../../../assets/screenshots/split-view.webp)

### Follow links in sliding note panels

In **Read** view, turn on **Sliding note panels** from the note view menu, or run **Toggle sliding note panels** in the command palette. Following a link to another note opens it to the right. Follow a different link from an earlier panel to replace the panels after it.

Scroll sideways or use **Previous panel** to return to a source. Linked panels are read-only previews; choose **Open in tab** to work with a linked note in the regular workspace. The trail clears when you switch notes, leave **Read**, or turn off sliding panels.

## Remember folded sections

When you collapse a section in Source or Live Preview, Lode remembers it the next time you open the note in the editor. Fold state stays on this device and does not change your Markdown. Lode skips saved folds if they no longer match the note.

To stop saving and restoring folds, turn off **Remember folded sections** in **Settings → Editor**.

## Edit nested lists

- Press **Ctrl+Shift+↑/↓** (**⌘⇧↑/↓** on macOS) to move a list item and its nested items one position within the same list.
- Press **Tab** to nest an item and its children under the previous item. Press **Shift+Tab** to move the branch up one level.
- Press **Enter** at the end of a parent item to add a child above its existing children. Press **Enter** on an empty item to outdent it or exit the top-level list. **Shift+Enter** adds an indented continuation line.
- Click the fold arrow beside a parent, or press **Ctrl+↑/↓** (**⌘↑/↓** on macOS) to fold or unfold its branch.
- In Live Preview and Reading view, use the triangle beside an ordinary list item to hide or show its nested list or extra paragraphs. For a paragraph, leave a blank line and indent the text to align with the parent’s title.
- Press **Ctrl+A** (**⌘A** on macOS) in a list item to select its text. Press again to select the containing list, then the entire note.
- In a list item, **Home** moves to the start of its text. Press it again to reach the Markdown marker. Live Preview shows indentation guides beside nested items.

In **Settings → Editor → Numbered list style**, choose **Outline** (`I. → A. → 1. → a. → i.`), **Classic Markdown** (`1.` at every level), or **Custom outline**. Enter custom levels as comma-separated markers, for example `1, a, i`. The pattern repeats at deeper levels.

In Live Preview, type a marker such as `A.` followed by a space to start a list in that style. Lode saves the style in a comment such as `<!-- lode-list:A -->` above the Markdown list.

## Style text and links

Select text or a Markdown link on one line and use the **Font** controls in the toolbar. Bold, italic, strikethrough, underline, small caps, superscript, and subscript show when they’re active. Use **Text color** and **Highlight color** to set or reset colors. The highlight button toggles the default highlight, and its arrow opens the color presets. To set or reset a font size, right-click the selection and choose **Font size…**. You can also type the syntax in Source or Live Preview.

In either editing view, select text and press **Ctrl+B** (**⌘B** on macOS) for bold or **Ctrl+I** (**⌘I**) for italic. Extra spaces at the edges stay outside the formatting. See [Format selected text](../settings/keyboard-shortcuts.md#format-selected-text) for the shortcuts for strikethrough, highlight, inline code, comments, and links.

Use **Paragraph style** to choose Normal or Heading 1–6. **Increase level** changes Heading 1 to Heading 2 or nests a list item under the previous item. **Decrease level** raises a heading or moves a nested list item and its children out one level.

![Split view showing the Markdown for colored text, a highlighted instruction, subscripts, superscripts, and small caps alongside the rendered note.](../../../assets/screenshots/inline-formatting.webp)

| Style | Markdown |
| --- | --- |
| Text color | `[Hello world]{green}` or `[Hello world]{#FF5733}` |
| Link label color | `[Link words](https://example.com){green}` |
| Underline | `[Hello]{u}` |
| Custom highlight | `[Hello]{bg:yellow}` |
| Superscript | `x[2]{sup}` |
| Subscript | `H[2]{sub}O` |
| Font size | `[Text]{size:18}` |
| Small caps | `[Hello]{sc}` |
| Strikethrough | `~~Hello~~` |

Put multiple attributes inside the same braces, as in `[Hello]{red,u,bg:yellow}` or `[Formula]{sup,red}`. Enter a CSS color name or a 3-, 4-, 6-, or 8-digit hex color. Font sizes use whole CSS pixels from 1 to 512. Attribute names and colors are case-insensitive, and spaces around commas are optional. If you repeat a setting or specify both `sup` and `sub`, the last value takes effect.

Existing notes using `{smallcaps}` still render. The toolbar writes `{sc}` when applying small caps.

Prefer `**bold**` and `*italic*` for emphasis. You can use them in the label, as in `[**Important**]{red}`, or combine `bold` and `italic` with other attributes, as in `[Important]{red,bold}`. Keep `==text==` for the default highlight. Attach braces directly to the closing bracket or to the closing parenthesis of a Markdown link.

If a complete attribute list contains an unknown attribute or an invalid value, Lode displays the original syntax, including brackets and braces. Inline code and fenced code blocks display the syntax as code. To edit an existing style from the toolbar, put the cursor inside the styled text and use its formatting control.

Live Preview and Read render these styles. The `.md` file stores the original syntax, so other Markdown editors may display the brackets and braces. See [Print and export](../import-export/export.md) for rendered formats.

## Add pronunciation above text

Write `{base|reading}` to show a reading above a word or character in **Live Preview** and **Read**. Click the annotation in Live Preview to edit its Markdown. The [Lode Writing Tools official plugin](https://github.com/lode-notes/official-plugins/tree/main/lode-spell-check#pronunciation-suggestions) can suggest Japanese and Mandarin readings, or Arabic readings with a local Mishkal setup.

```markdown
Japanese: {漢字|かんじ} or {食|た}べる
Chinese: {汉|hàn}{字|zì}
Cyrillic: {привет|privet}
Arabic: {مَرْحَبًا|marḥaban}
```

Keep both parts on one line. Spaces around either part are ignored. Put formatting around the annotation, as in `**{漢字|かんじ}**`. Use `\{` for a literal opening brace or `\|` for a literal pipe inside an annotation. In a Markdown table, escape the separator too: `{漢字\|かんじ}`.

## Insert emojis

While editing, click **Insert emoji** in the formatting toolbar or press **Ctrl+Shift+.** (**⌘⇧.** on macOS). You can also run **Insert emoji** from the command palette. Search by name, keyword, or emoji. Click a result or use the arrow keys and press **Enter** to insert it at the cursor or replace selected text. The picker works offline and shows recently used emojis when you open it.

## Write without distractions

In an editing view, scroll below the end of a note to bring its last line to the top of the editor. Enable **Layout → Writing controls → Typewriter mode** to keep the cursor near the middle as you type or move through the note.

On desktop, run **Toggle distraction-free mode** from the command palette or press **Ctrl+Shift+D** (**⌘⇧D** on macOS). The active editor fills the screen and hides tabs, sidebars, toolbars, and the status bar. In Split view, only the editable side is shown. Press **Esc**, use the shortcut again, or right-click and choose **Leave distraction-free mode** to return to your workspace.

In **Settings → Layout → Writing controls**, set **Writing focus** to **Sentence** or **Paragraph** to dim surrounding text while you edit in Source or Live Preview. It follows your cursor and is off by default.

Enable **Typewriter mode** to show a window of lines that follows the middle of the distraction-free editor as you scroll. This window takes priority over sentence or paragraph focus. In **Layout → Distraction-free mode**, set **Lines above center** and **Lines below center** to control how many lines stay at full opacity, and **Fade-out lines** to control how many lines gradually disappear on either side. Each defaults to **3**. Set the fade to **0** for a hard edge, or set all three to **0** to show one line at a time. Wrapped text counts as one Markdown line.

## Insert Markdown with slash commands

Type `/` at the start of a line to insert a heading, table, callout, or other Markdown. Type to filter, use the arrow keys to select, and press **Enter**. **Esc** closes the menu without removing what you typed.

```markdown
## Meeting notes

- [ ] Send the summary
- [x] Share the agenda

> [!tip]- Background
> This callout starts collapsed.

Mark something with ==highlighting== or add a %%hidden comment%%.
```

Add `+` after a callout type to make it collapsible and initially open.

## Follow footnotes

Click **Add footnote** in the formatting toolbar or press **Ctrl+Alt+Shift+F** (**⌘⌥⇧F** on macOS). Lode inserts `^[]` with the cursor between the brackets. Type the footnote there, or select text first to use it as the footnote.

Use **Insert named footnote** from the command palette to add a `[^name]` reference and its `[^name]: Footnote text` definition. Leave the definition empty to reuse an existing footnote.

Footnotes appear at the end of the rendered note by default, including in print and PDF. Open **Edit note properties → Footnote placement** to put them at the end of each heading section or of sections at a chosen heading level. A footnote used more than once appears in the section where it is first cited. Footnotes outside the selected sections appear at the end of the note. The setting is saved in the note’s `lode-footnotes` YAML property.

In **Read** or the rendered side of **Split**, click the superscript number to jump to the footnote. Click **↩** beside the footnote to return to the text. If several references share the same footnote, choose the return arrow for the reference you want.

![Read view after selecting a superscript footnote number. The footnote is outlined, and a return arrow appears beside its text.](../../../assets/screenshots/footnote-navigation.webp)

In **Live Preview**, click a numbered reference to jump to its named definition, then click **↩** to return to the reference you clicked. Click the surrounding text to reveal the Markdown on that line for editing.

## Edit text, headings, and tasks from the palette

Press **Ctrl+K** (**⌘K** on macOS) while editing a note. Use **Undo** to reverse each edit in one step.

- Run **Insert local date**, **Insert local time**, or **Insert local timestamp** at the cursor or over the selection. Set their patterns with **Configure date and time formats**. Use `YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, and `Z` for the local UTC offset. Put literal text in brackets, as in `YYYY-MM-DD[T]HH:mm:ssZ`.
- Type `@today`, `@tomorrow`, `@yesterday`, `@next Friday`, or `@1st January 2028` in a note or template. Live Preview and Reading view show the local date using your date pattern. English phrases stay in the Markdown and update at midnight. “Next” means the next occurrence after today; a missing year means the current year.
- Type `[[folder:` and select a project folder, or use **Copy link** in a folder’s menu. Follow the link to browse its notes in Files. For example, `[[folder:Projects/Travel|Travel]]` displays **Travel**.
- On mobile, tap the padlock in the note toolbar to protect the editor from accidental typing, formatting and task changes. Tap again to edit. The setting applies across notes on this device.
- Run **Insert or refresh table of contents** to add links to the note’s headings after its YAML properties. Keep both surrounding comments. Reading view and the preview in Split view update the links as headings change. Run the command again to refresh the Markdown list for other readers.
- On mobile, tap the floating **Outline** button in a note with headings, then tap a heading to jump to it.
- Run **Insert named footnote** to open the footnote dialog. With the cursor on a reference or definition, run **Jump between footnote reference and definition**. A definition with several references takes you to the first one.
- Select text and run **Uppercase selection**, **Lowercase selection**, **Title case selection**, **Slugify selection**, **Strip Markdown formatting**, or **Normalize punctuation**. Stripping formatting preserves text and link labels. Normalizing punctuation uses straight quotes and ASCII equivalents for dashes and ellipses.
- Select lines and run **Sort selected lines A–Z**, **Sort selected lines Z–A**, **Deduplicate selected lines**, **Join selected lines**, or **Remove blank lines**. A partial selection includes each line it touches. Deduplication keeps the first identical line, and joining trims each line and uses spaces between them.
- Put the cursor in a heading section and run **Promote heading section** or **Demote heading section** to change the level of its heading and all its descendants by one. **Move heading section up** and **Move heading section down** move the entire section among siblings at the same level.
- Put the cursor on a task to run **Toggle task status** or **Cycle task status**. The cycle is **To do**, **In progress**, **Done**, then **To do** again. **Convert list item to task** adds an unchecked box to the current list item. These commands also work with the planner disabled.

## Copy or move selected Markdown to another note

Select Markdown in the active editor and run **Copy selection to another note**, **Append selection to another note**, or **Prepend selection to another note**. Choose an existing note by name, alias, or path and confirm. **Copy selection** lets you choose the placement. Prepending inserts below the destination’s YAML frontmatter. The source note stays open.

To move the selection, run **Move selection to another note** from the command palette or the editor’s context menu. Choose an existing note and confirm. Lode appends the text to that note and replaces the selection with a link. Clear **Leave a link in the source note** to remove the selection entirely. In a local project, **Undo last project change** restores both notes.

## Reorder headings and edit tables

- In **Outline**, drag a heading above or below a sibling heading to move the whole section. On a touchscreen, drag from the heading’s level label, such as **H2**. With a heading focused, you can also press **Alt+↑** or **Alt+↓**.
- Type `|` and the first heading on a blank line. Press **Tab** to add another heading and **Enter** to create the first data row. You can also run **Insert table** from the command palette.
- Click a cell in Live Preview to edit it, and click outside it to finish. **Tab** and **Shift+Tab** move between cells. **Enter** moves down a row and leaves the table from the last row. **Shift+Enter** leaves from any row. Click the **+** below the table to add a row or column, or choose how many to remove from the bottom or right. Right-click and choose **Table actions…** to align, sort, transpose, or copy as CSV.
- Use **Table actions…** to insert, delete, and move rows or columns. In a blank cell, you can insert the sum or average of numeric cells above it.
- Drag across cells or click one cell and **Shift+click** another to select a range. With the keyboard, press **Escape** to leave cell text editing, then use **Shift+arrow keys** to extend the selection or **Ctrl+A** (**Cmd+A** on Mac) to select the entire table. Copy or cut with **Ctrl+C** or **Ctrl+X** (**Cmd** on Mac). Cutting clears cell contents and keeps the rows and columns.
- Select the destination cells and paste with **Ctrl+V** (**Cmd+V** on Mac). The paste starts at the top-left of the selection. It applies directly by default. Enable **Settings → Editor → Preview table pastes** to review a paste that extends outside the selection before applying it. You can also paste a spreadsheet range into its first destination cell or use **Paste into table…** to explicitly preview CSV or Markdown table text. Blank incoming cells clear their destinations, and one undo restores the previous values.
- Run **Repair table** from the command palette to fill missing cells, keep extra cells, or rebuild a missing or mismatched divider in a pipe-led table. Undo restores the original Markdown.
- Write `<!-- TBLFM: @2$3=@2$1*@2$2 -->` below a table and run **Recalculate table formulas** from a cell. This multiplies columns 1 and 2 in the first data row and writes to column 3. `@1` is the header, `@I` the first data row, and `@>` the last row. Use arithmetic or `sum`, `mean`, `min`, `max`, and `count` over a range. For example, `sum(@I..@-1)` sums the data above the destination in its column. Separate assignments with `::`.

### Work with larger tables

- **Select cells:** Drag across a range or use **Ctrl+click** (**Cmd+click** on Mac) to select separate cells. On touchscreens, use the selection handles. Press **Delete** on a selection to clear values while keeping the rows and columns.
- **Edit a selection:** Open **Table actions** to fill or format cells together, or copy them as Markdown, CSV, or TSV. Copying a selection with gaps preserves the gaps. Use Undo to reverse a bulk edit together.
- **Arrange the table:** Drag column boundaries to resize them, or use the row and column handles to reorder the table. Open the fullscreen table editor for more room on a small display. Table sizing does not change the Markdown cell values.
- **Navigate and find:** Use the Editor settings to customize table navigation. Search within the table to find a cell without searching the rest of the note.

For saved filters, pinned rows and columns, and custom styling, see the optional [Advanced Tables plugin](../settings/plugins.md#advanced-tables).

## Edit fenced code

In **Live Preview**, type inside a fenced code block or change its **Code language**. Both changes update the Markdown in the note. Choose **Copy code** to copy the code without its fences. Reading view also highlights supported languages and offers **Copy code**.

## Lint and format Markdown

Turn on **Settings → Editor → Markdown linting** or run **Enable Markdown linting** from the command palette. It flags skipped heading levels, inconsistent bullet markers, trailing whitespace, and any spacing, final newline, or code fence language rules you enable in the formatter. Click a finding to jump to it.

In a local project, run **Format Markdown** for the current note, use **Files → Select files → Format selected** for several notes, or run **Format project Markdown** to review changes across the project and choose which notes to update.

The formatter remembers your rules on this device. It can standardize bullets, trim removable trailing whitespace, add blank lines around top-level headings and fenced code blocks or after YAML frontmatter, collapse extra blank lines between blocks, add a final newline, and label untagged top-level code fences. [File Recovery](file-recovery.md) keeps previous versions.

## Add math or a diagram

Use `$x^2$` for inline math or `$$\frac{a}{b}$$` for a display equation. Math works offline. For a `mermaid` block, select **Download Mermaid** once in Lode Desktop. Later renders use the local copy.

Run **Insert math block** or **Insert Mermaid block** to add delimiters or wrap a selection. In Live Preview, choose **Edit equation** to change the TeX and preview the result before saving. Set `layout: elk` under `config` in the diagram's frontmatter to choose ELK. [Export diagrams and equations](../import-export/export.md#save-a-mermaid-diagram)

````markdown
```mermaid
---
config:
  layout: elk
---
flowchart LR
  Draft --> Review --> Publish
```
````
