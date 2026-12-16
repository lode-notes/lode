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

## Organize project tags

Open **Tags** in the sidebar to browse nested tags. Selecting `#work` lists notes tagged `#work` or any of its subtags, with each note listed once. Use the tag’s actions menu or right-click a tag in a note to start a search, require or exclude the tag in your current search, or open a random matching note.

Choose **Rename tag** from a tag’s actions, or run **Rename tag across project** from the command palette. Renaming `#work` to `#projects` also moves `#work/review` to `#projects/review`. Drag a tag onto another tag to fill in a new name under that branch, then review and submit it. Drag a tag from the sidebar or Reading view into the editor to insert it as text. Lode changes Markdown tags, YAML tags, and tag page aliases. If a destination tag already exists, choose **Merge tags** to apply the merge. Original versions of changed notes are available in File Recovery.

Choose **Create tag page** to create a note for the tag. You can also associate an existing note by adding a quoted tag alias such as `aliases: ["#work/review"]` to its frontmatter. The alias stays with the note when it moves. Use **Open tag page**, find it by its alias in the command palette, or Alt-click (Option-click on Mac) the tag. When several notes share the alias, the Tags sidebar lists the matching pages.

## Make a table, list, or gallery with Bases

1. Run **Create base** or open a `.base` file from **Files**.
2. Pick columns, filters, sort order, and layout in **Configure view**. Use **Add view** for another view in the same file.
3. Edit a cell or card property to update its note. Use **Edit YAML** for nested filters.
4. Use **Copy embed** to insert a view in a note: `![[Budget.base#This month]]`.

Search in **Ctrl+K** by Base file or saved view name. Choose **Open Base** to open the file or **Open Base view** to select that view in the focused pane.

With an approved v10 plugin that contributes a live view, choose its layout and edit its options in **Configure view**. Lode saves those settings in the `.base` YAML and uses them when you embed the view. An inline fenced `base` block can also name a plugin view and set its options. Formulas and summaries can call functions supplied by the active plugin. See [Build a plugin](../settings/build-a-plugin.md#use-the-plugin-api).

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
