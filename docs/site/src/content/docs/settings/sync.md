---
title: Lode Sync beta
description: Sync selected notes and attachments on desktop, edit synced notes offline on mobile, and manage cloud copies.
sidebar:
  label: Lode Sync beta
---

Lode Sync is an optional paid service. App settings and plugin data stay local. See the [billing and trial page](https://lodenotes.com/sync/) for current availability.

For free scheduled backups of committed changes from your desktop to a Git remote you choose, see [Project Git](../workflows/git.md#schedule-free-git-backups). Use one sync method per project.

| Platform | Sync support |
| --- | --- |
| Windows | Upload and download selected notes and folders. Opt in to automatic uploads for new attachments and download attachments on demand. |
| Linux (beta) | Supports the same desktop Sync features. Use a local project on Linux kernel 5.6 or later and an unlocked Secret Service keyring (such as GNOME Keyring). |
| Android (beta) | Create, edit, rename, and delete synced Markdown notes offline. Queue attachments for upload and open them on demand. |
| macOS | The public preview is for local projects. Sync requires a configured test build. |
| iPhone | Sync is available in configured test builds. See [GitHub Releases](https://github.com/lode-notes/lode/releases) for distribution. |

## Sync a project and link a second device

1. On desktop, open a local project outside Git and other sync services such as OneDrive. Choose **Lode Sync** and sign in with an emailed code.
2. Choose what to sync and set a Sync passphrase. Save the displayed recovery key, review your selection, and choose **Turn on Sync**. Edits in the selection sync automatically while the project is open.
3. On the second desktop, sign in to the same account and unlock the cloud project with the passphrase or recovery key. Choose **Open project**, name the new folder, and pick where to create it. Lode opens the folder and syncs edits from that device automatically.

Open **Lode Sync** again to see whether the current project is up to date on this device and when it last synced successfully. Open **Sync activity** to see waiting files or changes that need attention. Lode retries automatically when it can. Choose **Sync now** to check immediately.

To connect a folder that already has notes, open it and choose **Link the current folder for downloads first**. Lode uses one local file for identical notes at the same path. If the text differs, Lode keeps your local file and saves the cloud copy under a different name. Wait for the first download to finish before reviewing which local files to upload. Files at unresolved collision paths stay local.

When Lode saves a copy during a conflict, choose **Review saved copy** to compare it with the other version. Choose **Keep both** to clear the review and leave the files in the project.

## Repair Sync on desktop

Open **Lode Sync → Project sync settings → Repair Sync** for the current project. If the old folder is unavailable, select the cloud project to find its repair options.

- **Locate moved folder** reconnects the original folder after a move or rename that keeps its identity. Lode uses the same local edit journal and upload settings. If Lode can't verify the folder, use a recovery copy and compare it with the notes you have.
- **Review rebuild** lets you rebuild the download checkpoint. The next sync checks the current cloud state and keeps queued edits. If Sync is paused, resume it to run the rebuild.
- **Open a fresh copy** creates and opens a separate recovery folder. Lode downloads the cloud notes there. Attachments are available on demand. Edits you make in the recovery folder stay local, and the original connection keeps its files and pending edits.

## Open a synced project on mobile

1. After syncing a project from desktop, tap the **Lode Sync** cloud button on your phone and sign in to the same account.
2. Enter the passphrase or recovery key and tap **Unlock and open project**. If the account has multiple projects, match the project ID shown in desktop Sync settings. Give the project a name on this device to find it in the **Projects** picker later.
3. Choose **Open in workspace**, or open the named project from the **Projects** picker. Use the regular editor, file tree, tabs, and note search. Downloaded notes remain readable offline.

## Edit synced notes on mobile

Create a note, edit it in the workspace, or use its file actions to rename or delete it. Lode saves changes on the phone and queues them for the next connection. Confirm a deletion to remove the note across synced devices. On Android, queued saves can upload while the app is closed if Android runs its job and provides a connection.

Lode can merge edits to separate lines of a shared Markdown revision. When changes overlap, Lode preserves your edit as a recovered copy and syncs it automatically. Look for **Recovered** in the copy’s filename. A queued recovery copy stays available if uploads are temporarily blocked.

Use **Quick capture to Inbox → Save to Inbox** for a quick note. Include `Inbox/` in the receiving desktop’s Sync selection to see captures there.

## Transfer attachments and review history

To upload on desktop, include attachments in the selection, then enable automatic uploads for new attachments or queue a file under **Project sync settings → Attachment uploads**. A separate option syncs replacements, moves within the selection, and Lode Trash actions for files already verified against the cloud. On mobile, choose **Attachments → Add attachment** to queue a file, or use **Manage** on a synced attachment to move, replace, or delete it. Open synced files from a link or the attachment list. Desktop downloads preserve existing local files.

Open **Sync version history** from a synced note’s file or tab menu. You can also choose **Lode Sync → Version history** on desktop. Compare an older note version with the current cloud copy, or choose any two retained versions. On desktop, **Restore as new version** makes the selected version current while keeping the previous version in history. On mobile, **Restore note text** saves the earlier text into the note’s current name and folder and queues it for sync.

Each synced file keeps its current copy and up to 15 previous revisions after cleanup. Sync keeps the five most recent previous revisions and one additional revision per UTC day for today and the previous nine days, when those days contain older changes. Previous revisions expire 30 days after replacement at the latest. [Cloud retention policy](https://lodenotes.com/sync/retention/).

## Back up or recover a synced project

In **Lode Sync**, open or unlock your cloud project. Choose **Download whole project as ZIP** to save the current cloud copy, including attachments you haven’t downloaded to this device. The ZIP contains the notes, folders, and attachments that finished syncing. Store the ZIP somewhere you control and protect it as you would any copy of your project files.

Choose **Recover project** to see available daily backups. Pick a date, review the counts of notes, attachments, and folders, and choose **Open recovered copy**. Lode creates a separate local project you can open and edit. On desktop you choose its location. On mobile it appears in **Projects**.

Lode creates one encrypted backup per UTC day after the project starts syncing, while the account has active Sync access. Lode holds backups for up to seven days. Revisions and attachments still held by backups count toward Sync storage. You can access existing backups during the read-only grace period until they expire. Deleting the cloud project removes access to its backups.

## Understand encryption, pausing, and cancellation

Lode encrypts names, paths, and contents before upload. The service can see account information, opaque IDs, item types, sizes, and timing. Local notes stay readable on disk. Resetting sign-in doesn't recover encrypted copies.

Pausing clears upload approval. After trial or paid access ends, uploads stop. In the pilot, cloud copies are read-only for 15 days after an unpaid trial ends or 60 days after paid access ends. Download anything you want to keep before the deadline. Expiration does not touch notes or attachments already on your device, and local editing and export still work. **Delete cloud project…** revokes cloud access and queues removal from live storage sooner. See the [cloud retention policy](https://lodenotes.com/sync/retention/).
