---
title: Lode Sync beta
description: Sync selected Markdown notes and attachments, link a second device, and manage cloud copies.
sidebar:
  label: Lode Sync beta
---

Lode Sync is an optional paid service. Configured Windows, macOS, and Linux builds can sync selected notes and folders, with attachments on demand. App settings and plugin data stay local.

Choose **Lode Sync** above **Settings** to sign in or create an account using an emailed code. Return to the same button to inspect the open project's Sync status. See the [billing and trial page](https://lodenotes.com/sync/) for current availability.

See the [macOS preview checks](https://github.com/lode-notes/lode/blob/v1.1.1/docs/lode-sync.md#macos-preview-validation) and [Linux beta requirements](https://github.com/lode-notes/lode/blob/v1.1.1/docs/lode-sync.md#linux-beta-preview) for test builds. Configured Android builds support [offline reading and Inbox capture](https://github.com/lode-notes/lode/blob/v1.1.1/docs/lode-sync.md#android-sync-preview). Lode Sync is not available on iPhone.

## Sync a project and link a second device

1. In **Settings → Lode Sync (beta)**, sign in with the emailed code and set up the open project. Keep the passphrase or recovery key. Signing in doesn't unlock the project.
2. Use **Review upload selection** to approve what Lode sends. Don't enroll a project managed by Git or another sync service such as OneDrive.
3. On the second device, open an empty project and sign in to the same account. List cloud projects, pick the matching project ID, and unlock it with the passphrase or recovery key. The second device starts in download-only mode. Approve uploads separately to send edits from it.

## Transfer attachments and review history

Include attachments in the upload selection and queue a file under **Attachment uploads**. On the other device, use **List cloud attachments → Download**. Downloads won't overwrite files. Local moves and deletions aren't sent automatically. Use **Browse version history** to restore retained versions.

Each synced file keeps its current copy and up to 15 previous revisions after cleanup. Sync keeps the five most recent previous revisions and one additional revision per UTC day for today and the previous nine days, when those days contain older changes. Previous revisions expire 30 days after replacement at the latest. [Cloud retention policy](https://lodenotes.com/sync/retention/).

## Understand encryption, pausing, and cancellation

Lode encrypts names, paths, and contents before upload. The service can see account information, opaque IDs, item types, sizes, and timing. Local notes stay readable on disk. Resetting sign-in doesn't recover encrypted copies.

Pausing clears upload approval. After trial or paid access ends, uploads stop. In the pilot, cloud copies are read-only for 15 days after an unpaid trial ends or 60 days after paid access ends. Download anything you want to keep before the deadline. Expiration does not touch notes or attachments already on your device, and local editing and export still work. **Delete cloud project…** revokes cloud access and queues removal from live storage sooner. See the [cloud retention policy](https://lodenotes.com/sync/retention/).
