---
title: YAML properties, Bases, and Dataview
description: Add YAML frontmatter to Markdown notes, build editable Bases views, and run Dataview TABLE and LIST queries.
sidebar:
  label: Properties, Bases, and Dataview
---

Properties are YAML fields at the top of a Markdown file. Use them to filter or sort notes. In **Source** view, add this to `Projects/July review.md`:

```markdown
---
status: In progress
budget: 250
spent: 90
tags:
  - active
---

Notes from the July budget review.
```

## Add or copy properties

Run **Add property**, **Add alias**, or **Add tag** from **Ctrl+K** (**⌘K** on macOS) to edit the active note’s YAML frontmatter. Use **Copy properties from another note** to choose a source and add its missing fields to the active note. Existing fields keep their values. Use **Source** view if a field refers to a YAML anchor outside the copied fields.

## Edit properties in a note

Install **Inline Properties** under **Settings → Official plugins → Bundled with Lode**. Run **Insert inline property example** in an editable note, or add directives like these in Source view. They become controls and values in Live Preview and Reading view, including the reading pane in Split view.

```markdown
Status: :lode.properties/input[status; select; Planned; In progress; Done]
Current status: :lode.properties/value[status]
Complete: :lode.properties/input[done; checkbox]
:lode.properties/button[status; Mark done; Done]

Pages read: :lode.properties/input[pages; slider; 0; 250]
Progress: :lode.properties/progress[pages; 250]
Due: :lode.properties/input[due; date]
```

Use `text`, `number`, `date`, `checkbox`, `select`, or `slider` for an input. Text, numbers, and dates save when you leave the field. Press Enter to commit a text or number field right away. A progress bar starts at zero and uses a maximum of 100 when you omit the maximum. Buttons set the property to a string, number, boolean, or `null`. Use quotes for numeric-looking strings, such as `"100"`.

The first part of each directive names the target property. Use `/review/status` to reach `status` inside the `review` YAML mapping. Add a note name or project path followed by `::` to bind across notes, as in `:lode.properties/value[Projects/July review.md::status]`. A directive inside an embedded note uses the embedded note as its starting point. Place directives in ordinary Markdown text outside code spans and fences. Each directive fits on one line, with semicolons reserved as separators and square brackets reserved for the directive itself.

Changing a control updates the same YAML used by the Properties panel and Bases. A missing property is created when its value changes. If a control reports a type mismatch, inspect the property in Source view. Rendered exports show static values. A plain Markdown export carries the directives as text.

## Organize project tags

Open **Tags** in the sidebar to browse nested tags. Selecting `#work` lists notes tagged `#work` or any of its subtags, with each note listed once. Use the tag’s actions menu or right-click a tag in a note to start a search, require or exclude the tag in your current search, or open a random matching note.

Choose **Rename tag** from a tag’s actions, or run **Rename tag across project** from the command palette. Renaming `#work` to `#projects` also moves `#work/review` to `#projects/review`. Drag a tag onto another tag to fill in a new name under that branch, then review and submit it. Drag a tag from the sidebar or Reading view into the editor to insert it as text. Lode changes Markdown tags, YAML tags, and tag page aliases. If a destination tag already exists, choose **Merge tags** to apply the merge. Original versions of changed notes are available in File Recovery.

Choose **Create tag page** to create a note for the tag. You can also associate an existing note by adding a quoted tag alias such as `aliases: ["#work/review"]` to its frontmatter. The alias stays with the note when it moves. Use **Open tag page**, find it by its alias in the command palette, or Alt-click (Option-click on Mac) the tag. When several notes share the alias, the Tags sidebar lists the matching pages.

## Build a Base

1. Run **Create base** or open a `.base` file from **Files**.
2. Choose **Table**, **List**, **Gallery**, or **Board** in **Configure view**. **Add view** saves another layout in the same file. Use **Manage view** to reorder, duplicate, or delete views. The first view opens by default.
3. Choose columns and set filters for all views or the current view. **Add a condition** can combine rules that must match all, any, or none of the conditions. Use a formula or a group of YAML expressions for more complex filters.
4. Use **Copy embed** to insert a view in a note, for example `![[Budget.base#This%20month]]`. You can also put the Base YAML in a fenced `base` block.

Search in **Ctrl+K** by Base file or saved view name. Choose **Open Base** to open the file or **Open Base view** to select that view in the focused pane.

### Work with results

- **Search results** searches the displayed columns. **Copy results** copies tab-separated values and **Export CSV** saves the filtered view.
- Add multiple sort rules in priority order. Choose a grouping property, then use **Manage groups** to create empty groups, control which groups appear, or set their order. The headings in tables, lists, and galleries collapse on click.
- Edit a cell or card property to update the note’s YAML frontmatter. In a table, focus a cell and use the arrow keys to navigate, **Shift** with the arrow keys or a click to select a range, and **Enter** to open the cell action. Copy selected cells or paste tab-separated values into editable properties in the current group. Multi-note pastes in a local project can be reverted with **Undo last project change**.
- For a board, group by an editable property such as `note.status`. Drag a card or use its **Move card** menu to change that property. Grouping by `file.folder` lets you move files between folders. **New note** in a board column pre-fills that column’s property or folder.
- Configure a table’s row height, list markers and separators, or gallery and board widths. Galleries and boards accept local linked images and hex colors as covers.

### Calculate values and summaries

Add a named expression under **Add or update a formula**. You can display it as a column and use it for sorting, grouping, and filtering. Use the `formula` namespace to reuse an existing calculation. A quoted access such as `formula["Total cost"]` works with names containing spaces.

| Expression | Result |
| --- | --- |
| `budget - spent` | Amount left to spend |
| `if(due < today(), "Overdue", "Open")` | Status based on a date property |
| `(start + "2w").format("YYYY-MM-DD")` | Calendar date two weeks after `start` |
| `owner.asFile().properties.team` | Team property from a linked note |
| `list(items).map(value.asFile().properties.cost).sum()` | Total cost from linked notes |
| `file.hasLink(this.file)` | Whether the result links to the note containing the embed |

Use `file.links`, `file.backlinks`, or `file.embeds` to read project links. Use `this.file.folder` to refer to the folder of the open Base or the note containing the embed. List expressions can use `value`, `index`, and, in `reduce()`, `acc`. Date formatting supports `YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, and `SSS`.

In **Column summaries**, assign calculations such as **Sum**, **Average**, **Median**, or **Checked** to individual columns. A custom expression receives the column’s `values`, for example `values.filter(value > 0).mean().round(2)`.

### Plot places on a map

The optional **Bases Map** plugin adds a desktop **Map** layout. [Check package availability](../settings/plugins.md#downloadable-official-plugins) before installing. Add a **Map** view and select a column under **Marker coordinates property**. The view accepts comma-separated latitude and longitude text or a two-item list. **Marker title property** and **Marker color property** can use other columns. Select a marker to see its properties, drag to pan, or use the arrow keys and **+** or **−** while the map is focused. The included world map works offline.

Approved plugins can add live layouts and formula functions. Lode stores the layout options in the Base YAML so the same configuration works when embedded. See [Build a plugin](../settings/build-a-plugin.md#use-the-plugin-api).

## Read a Dataview query

Fenced Dataview `TABLE` and `LIST` queries read frontmatter and common `field:: value` fields. Supported clauses: `FROM`, `WHERE`, `SORT`, `GROUP BY`, and `LIMIT`. Lode doesn't run DataviewJS.

````markdown
```dataview
TABLE budget, spent, budget - spent AS "Remaining"
FROM "Projects" AND #active
WHERE budget > 0
SORT spent DESC
```
````

## Change a property across the project

Run **Browse project properties** to see where a field is used. Select a property to start a rename or type conversion across the project.

To combine changes, install **Frontmatter Migrations** under **Settings → Official plugins → Bundled** and run **Migrate project frontmatter**. Use **Add step** to combine changes, then **Preview migration** to review the affected notes. Steps run from top to bottom, so a conversion after a rename uses the new name. Resolve any conflicts before applying. After a rename, update saved queries that use the old name. To revert all steps together, use [Undo last project change](file-recovery.md#undo-a-project-wide-change).
