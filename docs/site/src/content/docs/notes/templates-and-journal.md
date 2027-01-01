---
title: Templates, journal notes, and quick capture
description: Reuse Markdown templates, customize daily through yearly journal notes, and save timestamped entries with Quick Capture.
sidebar:
  label: Templates and journal
---

**Create template** makes a Markdown file in `Templates/`. **Insert template** adds it to the current note. **New note from template** creates a separate note. The picker includes subfolders.

New notes created without a template start without an automatic title heading. To add a creation date and reusable YAML fields to new notes, configure [New notes under Project files](../settings/general.md#links-and-project-files).

In **New note → Use template**, choose an existing template or select **Create template**. Enter a file name and edit the template Markdown. When you save, the picker selects your new template and keeps the note's original name and folder.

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

## Give a template a slash shortcut

Save a file such as `Templates/Decision.md` with a `slash` property at the top:

```markdown
---
slash: /decision
---
Decision: {{prompt: Outcome}}
Next step: {{cursor}}
```

At the start of an empty line, type `/decision` and press **Enter**. Fill in the outcome and Lode places the cursor after **Next step:**. Templates without prompts insert immediately.

Start the shortcut with `/` and a letter or number. You can also use hyphens and underscores, as in `/action-items`. The menu shows the template path so you can distinguish matching shortcuts. Remove the `slash` property to unregister it. Lode omits that property when expanding a template, including when using the picker or an include, and keeps other properties.

## Create a named note rule

In the command palette, select **New note** or **New note from template · Name** and choose **Create named command**. For a monthly review, configure:

- **Command name:** `Monthly Review`
- **Filename pattern:** `{{date: YYYY-MM}} Review`
- **Destination folder:** `Reviews`
- **When a note already exists:** **Open existing note**

Running **Monthly Review** opens a note such as `Reviews/2026-02 Review.md`. Lode creates missing folders when it saves a new note and only asks for template fields if it needs to create that note. Choose **Create a numbered copy** to make a separate note every time; the second run adds ` (2)` to the filename.

Use a literal filename, `{{date}}` (local `YYYY-MM-DD`), or `{{time}}` (local `HH-mm`). Both tokens accept the date and time formats listed above. Enter folder names as they appear in Files, with `/` between nested folders, or leave the destination empty for the project root. Leave the pattern empty to keep the original note dialog. Rules are saved for the current project in this Lode profile. Use **Edit creation rule** or **Assign shortcut** on the named command in the palette.

## Make a section optional

Put `{{#if: Label}}` and `{{/if}}` on their own lines around the section:

```markdown
# {{title}}

## Discussion

{{#if: Include a follow-up checklist?}}
## Follow-up
- [ ] Send meeting notes
- [ ] Confirm next steps
{{/if}}
```

Check **Include a follow-up checklist?** when applying the template to keep that section. The checkbox starts unchecked. You can reuse a label to control several sections or nest one optional section inside another. If the label matches a text prompt such as `{{prompt: Next meeting}}`, Lode uses that text field instead of a checkbox and keeps the section when the answer is nonblank.

## Reuse imported templates

Copy Markdown templates into `Templates/` and apply them with the usual template commands. Lode recognizes these commands in `<% … %>` blocks alongside its own placeholders.

| Command | Result |
| --- | --- |
| `tp.file.title`, `tp.file.selection()` | The destination note title and selected Markdown. |
| `tp.date.now("YYYY-MM-DD", -1)`, `tp.date.tomorrow()`, `tp.date.yesterday()` | Dates relative to the current local day. `now` accepts an optional day offset. Formats include `YYYY-MM-DD`, `dddd, MMMM Do`, and `HH:mm`. Use square brackets for literal words. |
| `tp.system.prompt("Project name", "Planning")` | A field in the template form. The second argument is an optional starting value. Repeated labels share one answer. |
| `tp.file.include("[[Shared/Next actions]]")` | Includes a Markdown file inside `Templates/`. Use the exact path or a unique filename. |
| `tp.file.cursor()` | Places the caret at the first cursor marker after insertion or creation. |

Use literal arguments, with single or double quotes for text. If a command or include cannot be resolved, Lode leaves its text intact and shows a warning. Script blocks stay as text.

## Set a default template for a folder

To prefill new notes in `Projects/Client`, add `Templates/_defaults/Projects/Client/Default.md`. **New note** uses the closest matching folder default, then falls back to `Templates/_defaults/Default.md` for the project. This applies to the **New note** dialog outside `Templates/`. Choose **Use template** to pick a different one or **Create without template** to start with the usual heading.

## Open a daily or weekly note

**Daily Notes** is available on Windows, Linux, macOS, Android, and iPhone.

- **Open today’s note** opens or creates `Daily/YYYY-MM-DD.md`. New notes use `Templates/Daily.md` if it exists.
- **Open this week’s note** opens or creates the current ISO week’s note.
- **Open journal note by date** accepts `YYYY-MM-DD`, `today`, `yesterday`, `tomorrow`, `last week`, `next week`, and inputs such as `3 days ago`, `in 2 weeks`, or `+3d`. Choose which type of journal note to open.
- **Previous daily note**, **Next daily note**, **Previous weekly note**, and **Next weekly note** step from the journal note in the focused pane.
- **Open journal calendar** opens daily or weekly notes by date. Run **Show journal calendar in sidebar** to keep it beside the active note. **Open task calendar** displays scheduled tasks and journal notes together. [Tasks and Planning](../workflows/tasks.md)
- **Open daily note feed** reads existing notes that match your Daily Notes folder and filename pattern. It starts on the newest entry; scroll up to load older entries. Select a note title to open it for editing.
- Weekly notes use `Weekly/YYYY-Www.md` and `Templates/Weekly.md`. In journal templates, `{{date}}` is the selected day or the Monday of the selected week. [Customize paths, filenames, and templates](../settings/plugins.md#built-in-settings)

## Open a monthly or yearly note

Run **Open this month’s note** or **Open this year’s note** from Ctrl+K. In the **Journal calendar**, pick a month and choose **Monthly note** or **Yearly note**. **Open journal note by date** also accepts `YYYY-MM` for a monthly note and `YYYY` for a yearly note. Use the **Previous** and **Next** commands for the type of journal note in the focused pane.

| Note | Default path | Default template | Template date |
| --- | --- | --- | --- |
| Monthly | `Monthly/YYYY-MM.md` | `Templates/Monthly.md` | First day of the month |
| Yearly | `Yearly/YYYY.md` | `Templates/Yearly.md` | January 1 |

Without a template, new monthly and yearly notes start with **Review** and **Plan** headings. To change where notes go or which templates they use, open **Settings → Official plugins → Daily Notes** in the project. [Customize paths, filenames, and templates](../settings/plugins.md#built-in-settings)

## Capture an idea without switching notes

Run **Append to today’s note**, **Append to this week’s note**, **Append to this month’s note**, **Append to this year’s note**, or **Append to a note** from Ctrl+K. Type Markdown or edit the text filled from your selection. For **Append to a note**, search for the destination and choose **End of note** or a heading. Lode inserts heading text before the next heading and returns focus to the original note after saving. A missing journal note is created with its usual template.

**Quick capture** (**Ctrl+Shift+Enter** or **⌘⇧Enter**) appends to `Quick Capture.md` at the project root. If no project is open, pick one in the dialog. On Windows, **Save Quick Capture shortcut** creates a launcher that works when Lode is closed.

On desktop, choose **Open in separate window** from an empty Quick Capture dialog, or run **Open Quick Capture window** from the command palette. Turn on **Always on top** to keep the capture window visible over other apps. The pin starts off each time you open a new capture window. The window shows which project will receive your capture and stays open after saving.

In mobile builds after v1.6.1, add the **Lode Capture** Android home-screen widget to open Quick Capture or today’s note. On Android and iPhone, `lode://today` or `lode://daily` opens today’s journal note. Use `lode://capture?text=Call%20Sam` to prefill a draft or add `&path=Inbox%2FCalls.md` to propose a destination inside the project. In iOS Shortcuts, enable **Show in Share Sheet** for text, apply **URL Encode** to **Shortcut Input**, then pass the resulting link to **Open URLs**. Review or edit the draft in Lode, then tap **Save capture**.

In Android and iPhone builds after v1.6.1, tap **Capture** in the bottom toolbar to start or resume an unfinished draft. Tap the destination to choose `Quick Capture.md`, **Today’s note**, or a recent note, or to set a default for the project. To capture from another app, choose **Share → Lode**. On iPhone, tap **Add draft** in the share sheet and open Lode. Review the draft and destination before tapping **Save capture**.

To customize a Windows shortcut, append `"--to=Inbox/Meeting Notes.md" "--text=Follow up on the budget"` after `--capture` in its **Target** field. Use a project-relative Markdown path with `/` between folders. Lode creates the note and any missing folders when you save. You can edit the destination and text in the dialog before saving.

In PowerShell 7, pass the clipboard contents as a single text argument.

```powershell
& .\Lode-portable.exe --capture '--to=Inbox/Meeting Notes.md' "--text=$(Get-Clipboard -Raw)"
```

In a POSIX shell, pass text from standard input as an argument.

```sh
printf '%s\n' 'Follow up on the budget' |
  (lode --capture '--to=Inbox/Meeting Notes.md' "--text=$(cat)")
```

Both options are optional. Put `--text` last and keep each `--option=value` together as one argument. Pass only text you are comfortable exposing in local process command lines.

**New timestamped note** creates a blank dated note in the current note's folder.
