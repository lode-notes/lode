---
title: Paste rich text and tables as Markdown
description: Paste from websites, Word, or spreadsheets. Use plain-text paste or keep a clipboard file as an attachment.
sidebar:
  label: Paste as Markdown
---

**Clean Paste** normalizes Unicode, line endings, and nonbreaking spaces in Markdown pasted into the editor. Under **Settings → Official plugins → Bundled with Lode**, choose **Enable Clean Paste** or **Disable Clean Paste**. The command palette has the same controls, and Lode remembers your choice on this device. On mobile, use the system **Paste** action. Available formatting and files depend on what the system clipboard provides.

**Ctrl+V** (**⌘V** on macOS) converts rich text to Markdown. Switch to **Source** to inspect the result. In a project, pasted images become local [attachments](../notes/attachments.md).

| Clipboard content | Paste command |
| --- | --- |
| Plain text | **Ctrl+Shift+V** (**⌘⇧V** on macOS). |
| Spreadsheet or CSV | **Paste as table**. Normal paste also recognizes rectangular tab-separated grids. |
| URL with a label | Select the label text, then paste the URL over it. |
| Code or quoted text | **Paste as code block** or **Paste as quote**. |
| File without conversion | **Paste as attachment** if the clipboard provides the file. |

Find paste commands in the editor context menu or command palette. Each paste can be undone separately. If a command can't read the clipboard, try the system paste shortcut.

## Preview a conversion

Run **Open Paste Lab** to preview conversions. For files on disk, see [PDF import](pdf-and-ocr.md) or [Import Inbox](../workflows/import-inbox.md).
