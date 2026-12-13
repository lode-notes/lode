---
title: File Recovery and backups
description: Restore a Markdown draft or deleted note, resolve conflicting edits, or undo changes across a vault.
sidebar:
  label: File Recovery and backups
---

Run **File Recovery** to preview and restore a local copy. Recover it as a new note if you want to keep the current version. Lode checkpoints unsaved drafts after ten seconds of editing.

Run **File Recovery for current note** to see only versions of the note in the focused pane. Choose **Show all project versions** to clear the filter.

Run **Compare two notes** to choose any two project notes. To check the current note against a saved version, run **Compare current note with recovery snapshot** and pick a snapshot. The comparison shows the Markdown side by side and identifies the first differing line. It includes current edits in open notes.

## Resolve a change made outside Lode

Lode reloads an open file changed by another app if there are no unsaved edits. If both versions changed, choose **Compare**, **Keep my edits**, or **Use the other version**.

To reread the file manually, run **Reload note from disk**. If the note has unsaved edits, Lode asks before replacing them and keeps a copy in File Recovery if you confirm.

## Recover a note from Lode Trash

Run **Browse project Trash** from Ctrl+K to find deleted notes and files moved there by vault changes. Select a file to see its destination. Lode fills in the original path when available. Choose an existing folder or change the filename if that path is unavailable, then select **Restore file**. For older Trash entries, choose the destination folder manually.

## Undo a vault-wide change

**Undo last vault change** reverses the latest project replacement, note merge, property change, link repair, or attachment consolidation, even after a restart. It stops if an affected file changed or an original path is now in use. If so, check File Recovery or your project backup.

## Set an automatic backup schedule

Under **Settings → Backups**, set a schedule and copy limit for saved notes. The defaults are three daily copies for notes under 1 MB and one weekly copy for larger notes (1 MB and up). The schedule starts with the first saved change and runs while the project is open. Drafts and external edits are tracked separately.

For attachments or disk failure, keep a [separate copy of the project folder](../start/projects.md#back-up-notes-and-preferences-separately).
