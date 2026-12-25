---
title: Open an Obsidian vault in Lode
description: Open your Obsidian vault in Lode, import note bookmarks, and check support for wiki links, Bases, Dataview, Canvas, and tasks.
sidebar:
  label: Move from Obsidian
---

Copy your Obsidian vault, including attachments and subfolders. In Lode, choose **Open project** and select the copy. Ordinary Markdown files don't need conversion.

## Import bookmarks

Open the **Bookmarks** panel and click **Import…** next to **New group**. Lode tries to read `.obsidian/bookmarks.json` from the open project. If a file picker opens, select that file from your original vault or your copy. You may need to show hidden files to see the `.obsidian` folder.

Lode imports bookmarked Markdown notes and their top-level groups. It keeps existing bookmarks and skips duplicate notes, nested groups, and other targets such as headings, blocks, and searches. An import summary shows what was added or skipped.

## What to check first

- Follow a [wiki link](../notes/links.md) and open a note with a local image or embed.
- Check callouts, highlights, and math in [Read or Live Preview](../notes/editing.md).
- Compare [.base files and Dataview queries](../notes/properties-and-bases.md) with the originals.
- Open or edit existing JSON Canvas files in [Visual Workspace](../workflows/visual-workspace.md). Open an existing [Markdown Kanban board](../workflows/tasks.md#edit-an-existing-markdown-board) in Tasks and Planning.
- Reuse [supported Templater commands](../notes/templates-and-journal.md#reuse-imported-templates) by copying the Markdown templates into `Templates/`. Open Obsidian drawings with the [Excalidraw plugin](https://github.com/lode-notes/official-plugins/tree/main/lode-excalidraw).

## What does not automatically transfer?

Lode uses its own plugin, theme, and settings formats. It supports Dataview `TABLE`, `LIST`, `TASK`, and `CALENDAR` queries. A trusted Lode plugin can supply a live Bases layout or custom formula after its integration is ported and you approve the release in the project.

If you maintain an Obsidian plugin, see [Migrate an Obsidian plugin](../settings/migrate-obsidian-plugin.md) for hook equivalents, host-object adapters, and source ports of Title Sync and Case Formatter.

If a link is broken, check that you copied the target with its original name and path. Use [Attachment inspector](../notes/attachments.md#find-missing-or-duplicate-attachments) or [Repair broken links](../notes/links.md#repair-broken-links) to find other missing targets.
