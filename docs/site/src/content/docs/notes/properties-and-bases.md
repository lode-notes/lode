---
title: YAML properties, Bases, and Dataview
description: Add YAML frontmatter to Markdown notes, build editable Bases views, and run Dataview TABLE, LIST, TASK, and CALENDAR queries.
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

Select **Add YAML** at the top of a blank note, or run **Add YAML** from **Ctrl+K** (**⌘K** on macOS) at any time. Fill in the fields you need, such as title, tags, status, or dates, and select **Insert YAML**. This fills missing or empty fields and keeps existing values. Enter tags and aliases one per line.

Run **Add property**, **Add alias**, or **Add tag** from **Ctrl+K** (**⌘K** on macOS) to edit the active note’s YAML frontmatter. Use **Copy properties from another note** to choose a source and add its missing fields to the active note. Existing fields keep their values. Use **Source** view if a field refers to a YAML anchor outside the copied fields.

In **Note properties**, type `[[` in a text or list value to find a note. Pick a suggestion with the arrow keys and **Enter**, or click it, then save the property. Click a saved wikilink to open its destination, or click the property name to edit its value. This also works with existing nested fields such as `relationship.cites`.

## Edit properties in a note

Run **Insert inline property example** in an editable note, or add directives like these in Source view. They become controls and values in Live Preview and Reading view, including the reading pane in Split view.

```markdown
Status: :lode.properties/input[status; select; Planned; In progress; Done]
Current status: :lode.properties/value[status]
Complete: :lode.properties/input[done; checkbox]
:lode.properties/button[status; Mark done; Done]

Pages read: :lode.properties/input[pages; slider; 0; 250]
Progress: :lode.properties/progress[pages; 250]
Due: :lode.properties/input[due; date]
```

- **Inputs:** Use `text`, `number`, `date`, `checkbox`, `select`, or `slider`. Text, numbers, and dates save when you leave the field. **Enter** commits text or numbers immediately.
- **Values:** Buttons set a string, number, boolean, or `null`. Quote numeric-looking strings such as `"100"`. Progress defaults to a range of 0 to 100.
- **Targets:** Use `/review/status` for a nested YAML field or `Projects/July review.md::status` to bind to another note. In an embed, unqualified properties refer to the embedded note.
- **Syntax:** Use one line per directive in Markdown text. Semicolons separate arguments. Square brackets enclose them.

Controls write to YAML, creating missing properties on change. Check Source view for type mismatches. Rendered exports show static values. Markdown exports preserve directive text.

## Organize project tags

Open **Tags** in the sidebar to browse nested tags. Selecting `#work` lists notes tagged `#work` or any of its subtags, with each note listed once. Use the tag’s actions menu or right-click a tag in a note to start a search, require or exclude the tag in your current search, or open a random matching note.

Sort tags by name, number of matching notes, or **Last used**, which uses the most recently modified matching note. Sorting keeps nested tags together. Use **Filter by color** to find tags with a specific color or tags without one.

Choose **Select tags**, then check one or more tags. **Set tag color** saves colors for this project on the current device. **Move tags** moves the branches and their subtags under the parent you enter. Leave the parent blank to move them to the top level. **Apply to current note** adds the selected tags to the active note’s properties.

Use **Rename tag** or **Rename tag across project** to update Markdown tags, YAML tags, and tag page aliases. Renaming `#work` to `#projects` also renames `#work/review` to `#projects/review`. Drag a tag onto another to fill in its new parent, or drag it into the editor to insert its text. If the target exists, review and choose **Merge tags**. Originals are available in File Recovery.

Choose **Create tag page** to create a note for the tag. You can also associate an existing note by adding a quoted tag alias such as `aliases: ["#work/review"]` to its frontmatter. The alias stays with the note when it moves. Use **Open tag page**, find it by its alias in the command palette, or Alt-click (Option-click on Mac) the tag. When several notes share the alias, the Tags sidebar lists the matching pages.

### Define properties for a tag

Choose **Edit tag schema** from the tag’s actions menu to open its tag page in Source view. Lode creates the page if needed and adds example fields the first time. For a reading collection, use this frontmatter on the `#book` tag page.

```yaml
aliases: ["#book"]
lode-tag-schema:
  fields:
    Author: text
    Reading Status: [To read, Reading, Finished]
    Finished Date: date
```

Add `#book` to a note’s Markdown or YAML tags, then run **Edit note properties**. Select a suggested field and enter its value. Supported field types are `text`, `number`, `checkbox`, `date`, and `list`. A YAML list of strings defines a dropdown. Saving a field writes its value to the note’s frontmatter. Removing a tag leaves saved values in place.

To inherit fields, add `extends: ["#media"]` under `lode-tag-schema` and define a schema on the `#media` tag page. A field defined on the current tag takes precedence over inherited fields. If several parents define the same field, the first listed parent takes precedence. When applied tags disagree on a field, Lode shows a warning and lets you edit the property using the ordinary property controls. Use one schema per tag.

In **Configure view**, add the declared fields as Base columns. When you open a property cell on a tagged note, the editor uses the field’s declared type or choices.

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

**Visual Workspace** 0.7.0 and later includes the **Map** layout for saved and embedded Bases. [Check package availability](../settings/plugins.md#downloadable-official-plugins) before switching from standalone Bases Map. Add a **Map** view and select a column under **Marker coordinates property**. The view accepts comma-separated latitude and longitude text or a two-item list. **Marker title property** and **Marker color property** can use other columns. Select a marker to see its properties, drag to pan, or use the arrow keys and **+** or **−** while the map is focused. The included world map works offline.

Set **Initial center** and **Initial zoom** to open the map at a fixed location and scale. A zoom of `0` fits the results. Use **Fit places** to frame them again, or open **Places** to choose a note when several share a marker.

Approved plugins can add live layouts and formula functions. Lode stores the layout options in the Base YAML so the same configuration works when embedded. See [Build a plugin](../settings/build-a-plugin.md#use-the-plugin-api).

## Read a Dataview query

Fenced Dataview `TABLE`, `LIST`, `TASK`, and `CALENDAR` queries can use frontmatter and common `field:: value` fields. Lode supports `FROM`, `WHERE`, `SORT`, `GROUP BY`, and `LIMIT`. Lode doesn't run DataviewJS.

````markdown
```dataview
TABLE budget, spent, budget - spent AS "Remaining"
FROM "Projects" AND #active
WHERE budget > 0
SORT spent DESC
```
````

`TASK` filters individual Markdown checkboxes. Tasks inherit note properties and can define their own fields with annotations such as `[due:: 2026-12-21]`. Checking or unchecking a result updates the checkbox in its source note.

````markdown
```dataview
TASK
FROM "Projects"
WHERE !completed
WHERE due <= date(today)
SORT due ASC
```
````

`CALENDAR` plots notes by a date expression, such as a YAML date or `file.mday`. It defaults to `file.day`, which uses a date in the note name or its `date` property. The arrows jump to the previous or next month with results. Select a day to see and open its matching notes.

````markdown
```dataview
CALENDAR due
FROM "Projects"
```
````

## Change a property across the project

Run **Browse project properties** to see where a field is used. Select a property to start a rename or type conversion across the project.

To combine changes, run **Migrate project frontmatter**. Use **Add step** to combine changes, then **Preview migration** to review the affected notes. Steps run from top to bottom, so a conversion after a rename uses the new name. Resolve any conflicts before applying. After a rename, update saved queries that use the old name. To revert all steps together, use [Undo last project change](file-recovery.md#undo-a-project-wide-change).
