---
title: Open an Obsidian vault in Lode
description: Open your Obsidian Markdown files in Lode and check support for wiki links, Bases, Dataview, Canvas, and tasks.
sidebar:
  label: Move from Obsidian
---

Copy your Obsidian vault, including attachments and subfolders. In Lode, choose **Open project** and select the copy. Ordinary Markdown files don't need conversion.

## What to check first

- Follow a [wiki link](../notes/links.md) and open a note with a local image or embed.
- Check callouts, highlights, and math in [Read or Live Preview](../notes/editing.md).
- Compare [.base files and Dataview queries](../notes/properties-and-bases.md) with the originals.
- For JSON Canvas or tasks, install [Visual Workspace](../workflows/visual-workspace.md) or [Tasks and Planning](../workflows/tasks.md) under **Settings → Official plugins**.

## What does not automatically transfer?

Lode doesn't load Obsidian plugins, themes, or app settings. It supports Dataview `TABLE` and `LIST` queries, but not DataviewJS, other query types, or plugin-defined Bases views.

If a link is broken, check that you copied the target with its original name and path. Use [Attachment inspector](../notes/attachments.md#find-missing-or-duplicate-attachments) or [Repair broken links](../notes/links.md#repair-broken-links) to find other missing targets.
