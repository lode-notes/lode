---
title: Markdown tasks, calendar, and Kanban
description: View Markdown checkboxes in Lode's task planner. Set due dates, priorities, and recurrence.
sidebar:
  label: Tasks and Planning
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install **Tasks and Planning** in **Settings → Official plugins**, then run **Open task planner**. The planner reads Markdown checkboxes offline. **Add task** saves to a note or `Task Inbox.md`.

Use **Create task** in the palette to open the form with the focused note selected when available. **Open Today tasks** and **Open Upcoming tasks** filter by due, scheduled, or start date. **Open Overdue tasks** shows incomplete tasks with a past due date.

| View | What it shows |
| --- | --- |
| **Inbox** | Open and overdue tasks. Filter by text or priority. |
| **Calendar** | Tasks by due, scheduled, or start date. |
| **Agenda** | Dated tasks over a 7- or 30-day window. |
| **Kanban** | Drag cards between **To do**, **In progress**, and **Done**. |

## Store dates and recurrence in Markdown

Store dates, priority, and recurrence on the checkbox line. Lode reads Obsidian Tasks emoji fields and fields such as `[due:: 2026-12-31]`.

```markdown
- [ ] Review the budget ⏫ 🔁 every month on the last day ⏳ 2026-12-28 📅 2026-12-31
```

Completing a recurring task keeps the checked line and adds the next occurrence. Use rules such as `every 2 weeks` or `every month on the last day`. Add `when done` to count from completion. The calendar can also open [daily and weekly notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note).
