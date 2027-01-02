---
title: Markdown tasks, calendar, and Kanban
description: Plan Markdown tasks in Lode and build live dashboards with dates, priorities, recurrence, and dependencies.
sidebar:
  label: Tasks and Planning
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install and enable [Tasks and Planning](https://github.com/lode-notes/official-plugins/tree/main/lode-tasks-planning) for your local project. Find published releases under **Settings → Official plugins → Browse official**. To test a local build, use **Community plugins → Install from file**. Existing Markdown task lines and project planner preferences carry over.

Run **Open task planner** from the command palette. To go directly to its calendar, run **Open task calendar**. The planner reads Markdown checkboxes offline. **Add task** saves to a note or `Task Inbox.md`.

Use **Create task** in the palette to open the form with the focused note selected when available. **Open Today tasks** and **Open Upcoming tasks** filter by due, scheduled, or start date. **Open Overdue tasks** shows incomplete tasks with a past due date.

| View | What it shows |
| --- | --- |
| **Inbox** | Open and overdue tasks. Filter by text or priority. |
| **Calendar** | Tasks by due, scheduled, or start date. |
| **Agenda** | Dated tasks over a 7- or 30-day window. |
| **Kanban** | Drag cards between **To do**, **In progress**, and **Done**. |

With Tasks and Planning 0.3.0 or later, open **Card details** on a Kanban card to change its priority, due date, or assignee without leaving the board. These details stay on the original checkbox line. Assignees use `[assignee:: Dana Lee]`.

Drag a card above or below another card, or use the up and down buttons. Lane order is saved per project on this device and does not change the order of checkboxes in notes.

In the calendar, drag a task's **Due**, **Scheduled**, or **Starts** label to another day to change that date on the original checkbox. Drag the full card when it has only one date. In **Planner settings**, set the initial date filters, whether completed tasks are shown, and how many days Agenda displays.

## Run checklists, review notes, and capture meetings

Tasks and Planning 0.6.0 and later includes the former Runbooks and Meeting Notes tools alongside the planner. Use reusable Markdown checklists for recurring procedures, [track note review dates](../settings/plugins.md#track-note-reviews-with-runbooks), or [create meeting notes from a desktop calendar export](../settings/plugins.md#create-notes-from-calendar-exports). On compatible builds, the planner also offers an object explorer and task pages; see the [Tasks and Planning guide](https://github.com/lode-notes/official-plugins/tree/main/lode-tasks-planning).

## Create an inline Kanban board

With Tasks and Planning 0.5.0 or later, open a note in Live Preview and run **Insert Kanban board**. Add columns and cards, move cards by dragging on desktop or using the card’s **Actions** menu, and archive completed cards. Use **Filter cards** to match card text, tags, or dates. Reading view and embeds show the board without edit controls.

If you used the standalone **Kanban Boards** plugin, update Lode and enable Tasks and Planning before disabling Kanban Boards. Your existing boards and archives stay in the same Markdown notes.

## Build a contact or project timeline

In a Base, choose **Add view → Contact and project timeline** and pick a record from the Base results. In a related note, add `timeline_for: ["[[Projects/Website]]"]` to link it to the record. Use `date` for timeline entries, `people` for linked contacts, and `awaiting_reply: true` to flag a follow-up.

The timeline looks for related notes throughout the project; the Base filters only the record picker. **Needs attention** lists pending replies and due dates within seven days, due today, or overdue. [Full example](https://github.com/lode-notes/official-plugins/tree/main/lode-tasks-planning#contact-and-project-timelines-in-bases).

## Edit an existing Markdown board

With Tasks and Planning 0.2.0 or later, open a note with `kanban-plugin` in its frontmatter and run **Open Markdown board**. Drag a card within or between columns, or select it and use the move controls. The plugin saves the new order in the original note and preserves archived cards, board settings, and Markdown such as nested lists, links, and tags.

## Store dates and recurrence in Markdown

Store dates, priority, and recurrence on the checkbox line. Use emoji fields or inline fields such as `[due:: 2026-12-31]`.

```markdown
- [ ] Review the budget ⏫ 🔁 every month on the last day ⏳ 2026-12-28 📅 2026-12-31
```

Completing a recurring task keeps the checked line and adds the next occurrence. Use rules such as `every 2 weeks` or `every month on the last day`. Add `when done` to count from completion. The calendar can also open [daily and weekly notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note).

## Build a task dashboard

Add a fenced `tasks` block to any note. Live Preview and Reading view replace the block with matching checkboxes from across the project. Check a result to complete it in its original note, or click the note name to jump to the source.

````markdown
```tasks
not done
is not blocked
due on or before today
sort by due
sort by priority
group by folder
limit 25
```
````

Write one instruction per line. Tasks must match every filter. Lines starting with `#` are comments.

| Match by | Example instructions |
| --- | --- |
| Status and dependencies | `not done`, `done`, `in progress`, `is blocked`, `is not blocked` |
| Recurrence | `is recurring`, `is not recurring` |
| Dates | `overdue`, `has due date`, `no scheduled date`, `scheduled after today`, `done on yesterday`, `happens before in 7 days` |
| Priority | `priority is high` |
| Text or location | `description includes review`, `path does not include Archive/`, `filename includes Meeting`, `folder includes Work` |
| Current note or folder | `path here`, `folder here` |
| Task tags | `tags include #work` also matches `#work/review` |

Date filters accept `due`, `scheduled`, `start`, `done`, and `created`. Use `happens` to match any due, scheduled, or start date. Dates can be written as `YYYY-MM-DD`, `today`, `tomorrow`, `yesterday`, `in 7 days`, or `7 days ago`. Use `on`, `before`, `after`, `on or before`, or `on or after` to compare dates. Dates without a comparison match the exact day.

Add multiple `sort by` lines to break ties, and one `group by` line to add headings. Both support status, priority, path, filename, folder, and the five date fields. Sorting also supports `description`. Append `reverse` to reverse an order. `limit 25` keeps the first 25 matches after sorting.

## Track task dependencies

Open **Task dependencies** in the task form. Assign a unique **Task ID** to each prerequisite and enter those IDs, separated by commas, on the task waiting for them. Tasks can depend on checkboxes in other notes.

```markdown
- [ ] Draft the proposal 🆔 proposal-draft
- [ ] Check the figures 🆔 check-figures
- [ ] Send the proposal ⛔ proposal-draft, check-figures
```

The planner shows **Blocked** while a prerequisite is open or its ID is missing or duplicated. Complete the prerequisites to clear the blocked status. Use the Inbox dependency filter or a task query to focus on blocked or unblocked tasks.
