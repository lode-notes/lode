---
title: File Recovery and backups
description: Restore a Markdown draft or deleted note, resolve conflicting edits, or undo changes across a project.
sidebar:
  label: File Recovery and backups
---

Run **File Recovery** to preview and restore a local copy. Recover it as a new note if you want to keep the current version. Lode checkpoints unsaved drafts after ten seconds of editing.

Run **File Recovery for current note** to see only versions of the note in the focused pane. Choose **Show all project versions** to clear the filter.

Run **Compare two notes** to choose any two project notes. To check the current note against a saved version, run **Compare current note with recovery snapshot** and pick a snapshot. The comparison shows the Markdown side by side and identifies the first differing line. It includes current edits in open notes.

In File Recovery or below the snapshot comparison, expand **Rendered preview** to see the selected snapshot’s formatting. Links are inactive, and images and embeds appear as placeholders.

## Resolve a change made outside Lode

Lode reloads an open file changed by another app if there are no unsaved edits. If both versions changed, choose **Compare**, **Keep my edits**, or **Use the other version**.

To reread the file manually, run **Reload note from disk**. If the note has unsaved edits, Lode asks before replacing them and keeps a copy in File Recovery if you confirm.

## Recover a note from Lode Trash

Run **Browse project Trash** from Ctrl+K to find deleted files and folders. Select an item to see its destination. Lode fills in the original path when available. Choose an existing destination folder if the original parent no longer exists, then select **Restore file** or **Restore folder**. For older Trash entries, choose the destination folder manually.

An enabled plugin with the appropriate file permissions can restore a recorded item to a new project-relative destination. The destination must be unused. You can undo or redo the restore from the command palette.

## Undo a project-wide change

**Undo last project change** and **Redo project change** step through up to ten recorded changes, including project replacements, merges, property changes, link repairs, attachment consolidations, plugin batches, and structured frontmatter edits. Plugin moves and trash operations also appear in this history. History survives a restart. A new recorded change clears redo. History stops if an affected file changed or an original path is in use. If so, check File Recovery or your project backup.

## Set an automatic backup schedule

Under **Settings → Backups**, set a schedule and copy limit for saved notes. Defaults are three daily copies under 1 MB and one weekly copy at 1 MB or more. Choose an interval from ten minutes to 30 days or a threshold of characters added or deleted. Set the copy limit to **0** to stop automatic backups for that group.

The schedule starts with the first saved change while the project is open. Drafts and external edits have separate recovery entries.

Under **Settings → Backups → Keep snapshots for (days)**, you can also set an age limit. The default, **0**, means no age limit. A positive number of days permanently removes older local per-note snapshots, including automatic copies and saved versions from external edits. Lode checks the open project when you change the setting, open the project or File Recovery, and during its regular backup checks. Copy limits still apply to automatic backups. The age limit leaves unsaved drafts, Trash, project ZIPs, and Lode Sync history intact.

## Back up a project as dated ZIPs

On desktop, open the project and go to **Settings → Backups → Project ZIP backups → Choose backup folder**. Pick a folder on a separate drive or a mounted network share on another machine to protect against disk loss. The first backup starts immediately. By default, Lode makes a ZIP daily and keeps the last seven verified copies at that destination. Changing destinations leaves copies at the old destination in place.

ZIPs contain saved notes and attachments on this device, including files Git has never committed. They exclude Git history and some system and temporary files. For attachments only stored in Lode Sync, use **Download the current cloud copy**. Project ZIPs are ordinary, unencrypted ZIPs. The archive limits are 1 GiB unpacked and 20,000 files and folders.

Turn off **Include attachments** to save only Markdown notes (`.md` files) in future ZIPs, including when using **Back up now**. Notes-only and full ZIPs share the same copy limit. Notes-only backups leave out linked images, PDFs, and other non-Markdown files.

Lode runs backups while the desktop app is running, including in the tray. After a missed schedule it makes one catch-up ZIP with the current date and time. The Backups page shows the last verified copy, missed runs, and destination errors. A failed run keeps the previous copies; reconnect the destination and let Lode retry, or choose **Back up now**.

To recover, choose **Restore from ZIP** in Backups, or preview a ZIP from **Browse verified ZIPs**. Review its paths and choose **Restore to a new folder**. You can do this on a fresh installation without opening the original project. On Android and iPhone, use **Projects** to export a ZIP manually or choose **Import ZIP** to preview and restore one into a new local project. Mobile imports accept ZIP files up to 512 MiB before unpacking.

## Copy project backups off-device with rclone

Use your [rclone installation and a configured remote](https://rclone.org/docs/#configure). Run **Export project archive** in Lode and save a ZIP with a new name each time, such as `Notes-2026-12-26.zip`. If you use scheduled project ZIP backups, point rclone at the project's ZIP folder instead. Keep the ZIP folder outside the project.

Replace `./Notes ZIPs` with the local folder containing the ZIPs and `myremote:Lode Backups/Notes` with a dedicated folder on your remote. Run the first command to preview the upload, then run the second to copy:

```sh
rclone copy "./Notes ZIPs" "myremote:Lode Backups/Notes" --include "*.zip" --immutable --dry-run
rclone copy "./Notes ZIPs" "myremote:Lode Backups/Notes" --include "*.zip" --immutable
```

`copy` leaves older remote ZIPs in place, even after Lode prunes local copies. `--immutable` refuses to overwrite a changed ZIP with the same name. Use the second command in Task Scheduler or a cron job to automate uploads. Schedule it after Lode has time to finish the ZIP, use an absolute local path, and check that the scheduled job runs under an account that can access the rclone config. Review the remote periodically so old backups don't fill your storage. Use an [rclone crypt remote](https://rclone.org/crypt/) if you want the ZIPs encrypted before upload.

To test a restore, list the remote ZIPs and download one by its exact name into a separate local folder:

```sh
rclone lsf "myremote:Lode Backups/Notes" --files-only
rclone copyto "myremote:Lode Backups/Notes/Notes-2026-12-26.zip" "./Lode Restore/Notes-2026-12-26.zip" --immutable
```

Unzip it into a new folder, open that folder in Lode, and check a note and an attachment.
