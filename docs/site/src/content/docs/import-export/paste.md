---
title: Paste rich text and tables as Markdown
description: Paste from websites, Word, or spreadsheets. Use plain-text paste or keep a clipboard file as an attachment.
sidebar:
  label: Paste as Markdown
---

**Clean Paste** normalizes Unicode, line endings, and nonbreaking spaces in Markdown pasted into the editor. Clean Paste is on by default. Use **Enable Clean Paste** or **Disable Clean Paste** in the command palette to change the preference for this device. On mobile, use the system **Paste** action. Available formatting and files depend on what the system clipboard provides.

Turn on **Settings → General → Editor → Show paste options** to choose a format after a normal paste. Lode inserts the content first, then offers formats such as plain text, Markdown links, quotes, or tables based on the clipboard. Choose **Keep current format** or press **Esc** to leave the paste as it is. The setting is off by default.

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
