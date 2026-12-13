---
title: Lode Sync beta for Windows
description: Sync selected Markdown notes and attachments, link a second Windows device, and manage cloud copies.
sidebar:
  label: Lode Sync beta
---

Lode Sync is an optional paid service. The client ships with Windows and macOS builds. A build configured for the service can sync selected notes and folders, with attachments on demand. App settings and plugin data stay local.

Choose **Lode Sync** above **Settings** to sign in or create an account using an emailed code. Return to the same button to inspect the open project's Sync status. You can also [start a trial or manage billing on the web](https://lodenotes.com/sync/). New subscribers get 30 days free, then $2.49 USD per month.

macOS preview builds are for [validation](https://github.com/lode-notes/lode/blob/main/docs/lode-sync.md#macos-preview-validation). Lode Sync is not available on Linux, Android, or iPhone.

## Sync a project and link a second device

1. In **Settings → Lode Sync (beta)**, sign in with the emailed code and set up the open project. Keep the passphrase or recovery key. Signing in doesn't unlock the project.
2. Use **Review upload selection** to approve what Lode sends. Don't enroll a project managed by Git or another sync service such as OneDrive.
3. On the second device, open an empty project and sign in to the same account. List cloud projects, pick the matching project ID, and unlock it with the passphrase or recovery key. The second device starts in download-only mode. Approve uploads separately to send edits from it.

## Transfer attachments and review history

Include attachments in the upload selection and queue a file under **Attachment uploads**. On the other device, use **List cloud attachments → Download**. Downloads won't overwrite files. Local moves and deletions aren't sent automatically. Use **Browse version history** to restore retained versions.

## Understand encryption, pausing, and cancellation

Lode encrypts names, paths, and contents before upload. The service can see account information, opaque IDs, item types, sizes, and timing. Local notes stay readable on disk. Resetting sign-in doesn't recover encrypted copies.

Pausing clears upload approval. After trial or paid access ends, uploads stop. In the beta, cloud copies are read-only for 15 days after an unpaid trial ends or 60 days after paid access ends. Download anything you want to keep before the deadline. Expiration does not touch notes or attachments already on your device, and local editing and export still work. **Delete cloud project…** revokes cloud access and queues removal from live storage sooner. See the [cloud retention policy](https://lodenotes.com/sync/retention/).
