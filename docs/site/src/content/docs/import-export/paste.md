---
title: Paste rich text and tables as Markdown
description: Paste from websites, Word, or spreadsheets. Use plain-text paste or keep a clipboard file as an attachment.
sidebar:
  label: Paste as Markdown
---

**Clean Paste** normalizes Unicode, line endings, and nonbreaking spaces in Markdown pasted into the editor. Clean Paste is on by default. Use **Enable Clean Paste** or **Disable Clean Paste** in the command palette to change the preference for this device. On mobile, use the system **Paste** action. Available formatting and files depend on what the system clipboard provides.

Normal paste shows **Paste options** after inserting your content. The options depend on what you copied. Open **Advanced** for formats such as source citations, tracking-free links, HTML source, JSON tables, task lists, and cleanup for copied text. You can remember the next text format for that clipboard type and still choose a different format on a later paste.

Choose **Keep current format** or press **Esc** to keep what was inserted. To disable the automatic popup, use **Turn off paste popup** at the bottom of **Advanced** or change **Settings → General → Editor → Show paste options**. Dedicated commands such as **Paste as plain text** skip the popup.

In **Settings → Keyboard shortcuts**, assign **Normal paste** or **Show paste options**. The latter reopens the choices for the latest normal paste while its text and cursor position are still current, even if the automatic popup is off.

**Ctrl+V** (**⌘V** on macOS) converts rich text to Markdown. Switch to **Source** to inspect the result. In a project, pasted images become local [attachments](../notes/attachments.md).

| Clipboard content | Paste command |
| --- | --- |
| Plain text | **Ctrl+Shift+V** (**⌘⇧V** on macOS). |
| Spreadsheet or CSV | **Paste as table**. Normal paste also recognizes rectangular tab-separated grids. |
| URL with a label | Select the label text, then paste the URL over it. |
| Code or quoted text | **Paste as code block** or **Paste as quote**. |
| File without conversion | **Paste as attachment** if the clipboard provides the file. |

Find paste commands in the editor context menu or command palette. Each paste can be undone separately. If a command can't read the clipboard, try the system paste shortcut.

To fill an existing table, paste a copied spreadsheet range into its first destination cell in Live Preview. For CSV or Markdown table text, run **Paste into table…**. Check the preview before applying it. Blank cells in the copied range clear their destinations. [Edit and repair tables](../notes/editing.md#reorder-headings-and-edit-tables)

## Preview a conversion

Run **Open Paste Lab** to preview conversions. For files on disk, see [PDF import](pdf-and-ocr.md) or [Import Inbox](../workflows/import-inbox.md).
