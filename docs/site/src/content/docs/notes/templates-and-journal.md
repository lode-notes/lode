---
title: Templates, daily notes, and quick capture
description: Reuse Markdown templates, customize daily and weekly notes, and save timestamped entries with Quick Capture.
sidebar:
  label: Templates and journal
---

**Create template** makes a Markdown file in `Templates/`. **Insert template** adds it to the current note. **New note from template** creates a separate note. The picker includes subfolders.

Search Ctrl+K for a template name or subfolder and choose **Insert template · Name**. Lode inserts it at the cursor or replaces selected Markdown after collecting any template fields. To reuse Markdown from the active editor, select it, run **Save selection as template**, and enter a file name. Lode saves it in `Templates/` and keeps your note open.

Choose **New note from template · Name** to start a new note with a specific template. Use **Create named command** on either palette result to give it a shorter name, then **Assign shortcut** to bind a key.

```markdown
# {{title}}

Date: {{date: YYYY/MM/DD}}
Project: {{prompt: Project name}}
Follow up: {{date+1w}}

{{include: Shared/Next actions}}

## Notes

{{cursor}}{{selection}}
```

| Placeholder | Result |
| --- | --- |
| `{{title}}`, `{{path}}`, `{{folder}}` | The destination filename without `.md`, the project-relative path including `.md`, and the parent folder. `{{folder}}` is empty at the project root. |
| `{{date}}`, `{{time}}` | Local date in `YYYY-MM-DD` and time in `HH:mm`. Date and time formats accept `YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, and `Z` for the UTC offset. Put literal text in square brackets, as in `{{time: HH:mm [local]}}`. |
| `{{date-1d}}`, `{{date+2w: MM/DD}}` | Calendar days or weeks before or after the template date. Days are the default unit. |
| `{{prompt: Project name}}` | A field you fill in when applying the template. Repeated labels share one answer. |
| `{{include: Shared/Next actions}}` | Reuses `Templates/Shared/Next actions.md`. Use the exact path relative to `Templates/`. Includes can contain placeholders, prompts, and other includes. |
| `{{selection}}`, `{{cursor}}` | Reuses selected Markdown on insertion and places the caret at the first cursor marker after insertion or creation. |

## Set a default template for a folder

To prefill new notes in `Projects/Client`, add `Templates/_defaults/Projects/Client/Default.md`. **New note** uses the closest matching folder default, then falls back to `Templates/_defaults/Default.md` for the project. This applies to the **New note** dialog outside `Templates/`. Choose **Use template** to pick a different one or **Create without template** to start with the usual heading.

## Open a daily or weekly note

**Daily Notes** is available on Windows, Linux, macOS, Android, and iPhone.

- **Open today’s note** opens or creates `Daily/YYYY-MM-DD.md`. New notes use `Templates/Daily.md` if it exists.
- **Open this week’s note** opens or creates the current ISO week’s note.
- **Open journal note by date** accepts `YYYY-MM-DD`, `today`, `yesterday`, `tomorrow`, `last week`, `next week`, and inputs such as `3 days ago`, `in 2 weeks`, or `+3d`. Choose whether to open a daily or weekly note.
- **Previous daily note**, **Next daily note**, **Previous weekly note**, and **Next weekly note** step from the journal note in the focused pane.
- **Open journal calendar** opens daily or weekly notes by date. **Open task calendar** displays scheduled tasks and journal notes together. [Tasks and Planning](../workflows/tasks.md)
- Weekly notes use `Weekly/YYYY-Www.md` and `Templates/Weekly.md`. In journal templates, `{{date}}` is the selected day or the Monday of the selected week. [Customize paths, filenames, and templates](../settings/plugins.md#built-in-settings)

## Capture an idea without switching notes

Run **Append to today’s note**, **Append to this week’s note**, or **Append to a note** from Ctrl+K. Type Markdown or edit the text filled from your selection. For **Append to a note**, search for the destination and choose **End of note** or a heading. Lode inserts heading text before the next heading and returns focus to the original note after saving. A missing daily or weekly note is created with its usual template.

**Quick capture** (**Ctrl+Shift+Enter** or **⌘⇧Enter**) appends to `Quick Capture.md` at the project root. If no project is open, pick one in the dialog. On Windows, **Save Quick Capture shortcut** creates a launcher that works when Lode is closed.

**New timestamped note** creates a blank dated note in the current note's folder.
