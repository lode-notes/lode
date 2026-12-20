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
| Windows | Upload and download selected notes and folders, with attachments on demand. |
| Linux (beta) | Supports the same desktop Sync features. Use a local project on Linux kernel 5.6 or later and an unlocked Secret Service keyring (such as GNOME Keyring). |
| Android (beta) | Read and edit downloaded Markdown notes offline. Lode queues edits and new Inbox captures for upload. |
| macOS | The public preview is for local projects. Sync requires a configured test build. |
| iPhone | Sync is available in configured test builds. See [GitHub Releases](https://github.com/lode-notes/lode/releases) for distribution. |

## Sync a project and link a second device

1. On desktop, choose **Lode Sync** above **Settings** to sign in with an emailed code and set up the open project. Keep the passphrase or recovery key. Signing in doesn't unlock the project.
2. Use **Review upload selection** to approve what Lode sends. Don't enroll a project managed by Git or another sync service such as OneDrive.
3. On the second desktop, open an empty project and sign in to the same account. Choose **List cloud projects**, pick the matching project ID, and unlock it with the passphrase or recovery key. The linked project starts in download-only mode. Approve uploads separately to send edits from it.

Open **Lode Sync** again to check the current project's Sync status.

## Read synced notes on Android

1. After syncing a project from desktop, tap the **Lode Sync** cloud button on your phone and sign in to the same account.
2. Tap **List cloud projects**, choose the project ID shown on desktop, enter the passphrase or recovery key, and tap **Unlock project**.
3. Tap **Sync now** to fetch updates. Open a note under **Synced notes**. Downloaded notes remain readable offline.

## Edit synced notes on mobile

On Android, choose **Edit note → Save note** on a downloaded note. The saved Markdown stays on the phone and uploads when Lode is open, connected, and allowed to upload. Attachments, renaming, and deletion require desktop.

If another device edits, renames, or deletes the same note before your edit syncs, open **Saved conflict**. Choose **Save as a new Inbox note** to upload your draft as a separate file.

Use **Quick capture to Inbox → Save to Inbox** to add a new note. Lode saves it on the phone and uploads it to `Inbox/` when the app is open, connected, and the account can upload. The receiving desktop must be linked in download-only mode or include `Inbox/` in its Sync selection.

## Transfer attachments and review history

Include attachments in the upload selection and queue a file under **Attachment uploads**. On the other device, use **List cloud attachments → Download**. Downloads won't overwrite files. Local moves and deletions aren't sent automatically. Use **Browse version history** to restore retained versions.

Each synced file keeps its current copy and up to 15 previous revisions after cleanup. Sync keeps the five most recent previous revisions and one additional revision per UTC day for today and the previous nine days, when those days contain older changes. Previous revisions expire 30 days after replacement at the latest. [Cloud retention policy](https://lodenotes.com/sync/retention/).

## Understand encryption, pausing, and cancellation

Lode encrypts names, paths, and contents before upload. The service can see account information, opaque IDs, item types, sizes, and timing. Local notes stay readable on disk. Resetting sign-in doesn't recover encrypted copies.

Pausing clears upload approval. After trial or paid access ends, uploads stop. In the pilot, cloud copies are read-only for 15 days after an unpaid trial ends or 60 days after paid access ends. Download anything you want to keep before the deadline. Expiration does not touch notes or attachments already on your device, and local editing and export still work. **Delete cloud project…** revokes cloud access and queues removal from live storage sooner. See the [cloud retention policy](https://lodenotes.com/sync/retention/).
