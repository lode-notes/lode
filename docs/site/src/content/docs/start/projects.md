---
title: Open, move, and back up projects
description: Where Lode stores Markdown notes, attachments, and settings, and what to copy when moving or backing up a project.
sidebar:
  label: Projects and local files
---

A project is a local folder. Lode stores notes as `.md` files and keeps attachments in the same folder tree.

## Open or switch projects

In Lode Desktop, choose **Open project** on the left. Select a recent project to reopen it directly, or choose **Open folder…** to select an existing notes folder or an empty one. Star any project to keep it in **Favorites**. Lode may ask once for access to a folder it hasn’t remembered on this device.

Choose **Open in new window…** to select another folder while you keep working in your current project. Recent and favorite projects also have an **Open in new window** button beside their names.

Press **Ctrl+K** (**⌘K** on macOS) and type the name of a recent desktop project, a project stored on your phone, or a saved workspace. Choose the **Projects** filter to narrow the results. Choosing a workspace opens its project and restores its saved tabs, panes, note views, and sidebar settings. Use **Save current workspace** to name a layout.

Lode updates **Files** automatically when files and folders change on disk. You can run **Refresh project** from the command palette to rescan immediately. Rename or move notes from the **Files** context menu to update links. To fix links left behind, use [Repair broken links](../notes/links.md#repair-broken-links).

Run **Reveal active file in project tree** in the [command palette](../settings/keyboard-shortcuts.md) to locate the focused pane’s file in **Files**. **Go to parent folder** takes you to its containing folder or the project root. In Lode Desktop, **Reveal active file in system file manager** finds the file outside Lode, and **Open project folder** opens the project root.

Use [Lode Web Clipper](../import-export/web-clipper.md) to save a page or selection from your browser directly into this folder as a Markdown note.

## Folder notes

When you use **New folder**, Lode adds a blank Markdown note with the same name, such as `Projects/Projects.md`. Turn off **Automatically create folder notes** in **Settings → Project files** to skip this step for new folders.

Click a folder name to open its note. Click the arrow or double-click the name to expand or collapse the folder. If the folder has no note, a single click on the name expands or collapses it.

For an existing folder without a note, choose **Create folder note** from its menu. You can start with the folder’s default template or choose a different template. Run **Create missing folder notes** from the command palette to add blank notes across the project.

Run **Open containing folder note** from the command palette to open the folder note for the current file. From a folder note, the same command opens the parent folder’s note when one exists.

Folder notes appear on their folder rows in **Files**. To work with the Markdown file directly, use **Reveal folder note file** from the folder menu or switch on **Select files**.

## Move, rename, or archive selected files

Use **Select files** in the Files sidebar, then run **Move selected files**, **Rename files by pattern**, or **Archive files** from Ctrl+K. With no selection, the commands use the file in the focused pane. You can also select file results directly in the palette and use its batch actions.

For a move, choose a destination folder. For a pattern rename, use `{name}` for the original name and `{n}` for the number in path order, as in `{n} - {name}`. Lode keeps the extension. Archiving moves the files into the project’s **Archive** folder and creates it when needed. Review the destination paths and any collisions before applying.

## Split or merge notes

Select Markdown and run **Extract selection to a new note**, or use the scissors button on an Outline heading to extract its whole section. Choose a name and folder. Lode leaves a link in the source, updates links to moved headings, and adjusts relative attachment paths.

Run **Merge note into another note** from the palette or Files menu. Choose a destination, select **Append** or **Prepend**, and review the result. Lode updates links, adds suffixes to conflicting incoming headings, and moves the source to **Lode Trash**. [Undo a project-wide change](../notes/file-recovery.md#undo-a-project-wide-change)

## Move a project to another computer

1. Let Lode finish saving, then copy the entire folder or run **Export project archive** in the installed app to save it as a ZIP. Both preserve relative paths.
2. Unzip the archive if you made one. On the new computer, select the project folder with **Open project**.
3. To transfer preferences, run **Export settings** from Ctrl+K or **Settings → Backups**, then **Import settings** on the new computer. Import replaces settings after confirmation. Check saved project paths afterward.

## Back up notes and preferences separately

| Data | Backup |
| --- | --- |
| Markdown notes, templates, and attachments | **Export project archive** or a copy of the whole project folder |
| Preferences, project paths, bookmarks, and saved workspaces | **Export settings** |
| Previous versions and drafts | Recover a copy in [File Recovery](../notes/file-recovery.md) |

A settings export doesn't include notes or attachments.
