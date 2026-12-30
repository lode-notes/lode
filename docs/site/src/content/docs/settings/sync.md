---
title: Lode Sync
description: Sync selected notes and attachments on desktop, edit synced notes offline on mobile, and manage cloud copies.
sidebar:
  label: Lode Sync
---

Lode Sync is now in production on Windows, Linux, and Android as of Lode 1.4.3. It’s an optional paid service. App settings and plugin data stay local. Visit the [Lode Sync account page](https://lodenotes.com/sync/) to start a trial or manage your subscription.

Visit the account page to see available monthly and annual billing options.

For desktop-to-desktop sync without a Lode subscription, see [Self-hosted sync with Nextcloud or Syncthing](self-hosted-sync.md). For free scheduled backups of committed changes from your desktop to a Git remote you choose, see [Project Git](../workflows/git.md#schedule-free-git-backups). Use one sync method per project.

| Platform | Sync support |
| --- | --- |
| Windows | Upload and download selected notes and folders. Opt in to automatic uploads for new attachments and download attachments on demand. |
| Linux | Supports the same desktop Sync features. Use a local project on Linux kernel 5.6 or later and an unlocked Secret Service keyring (such as GNOME Keyring). |
| Android | Create, edit, rename, and delete synced Markdown notes offline. Queue attachments for upload and open them on demand. |
| macOS | The public preview is for local projects. Sync requires a configured test build. |
| iPhone | Sync is available in configured test builds. See [GitHub Releases](https://github.com/lode-notes/lode/releases) for distribution. |

## Sync a project and link a second device

1. On desktop, open a local project outside Git and other sync services such as OneDrive. Choose **Lode Sync** and sign in with an emailed code.
2. Choose **Set up Sync → Sync this folder**. Choose what to sync and set a project passphrase. Choose **Copy recovery key**, save it outside the project, then verify it by pasting your saved copy. Review your selection and choose **Turn on Sync**. Edits in the selection sync automatically while the project is open.
3. On the second desktop, sign in to the same account and choose **Set up Sync → Open my project on this device**. Unlock the project with the passphrase or recovery key, name the new folder, and pick where to create it.

The emailed code signs you in to your account. The project passphrase and saved recovery key each unlock the encrypted project. If the project is still unlocked on another device, choose **Unlock with another device** here and **Approve a new device** there. Follow the steps to scan the QR codes or copy and paste the codes, and enter the short verification code shown on the other device at each step. If time runs out, choose **Restart device setup** on the new device.

Open **Lode Sync** again to see whether the current project is up to date on this device and when it last synced successfully. Open **Sync activity** to see waiting files or changes that need attention. Lode retries automatically when it can. Choose **Sync now** to check immediately.

To use an existing folder, choose **Set up Sync → Connect a folder that already has notes**. Select the folder and the synced project, then choose **Preview connection**. The preview counts matching notes, notes to download, and notes to review. Matching notes share a file. If the text differs, Lode keeps your local file and saves the cloud copy under a different name. After connecting, wait for the first download to finish before reviewing which local files to upload. Files at unresolved collision paths stay local.

When Lode saves a copy during a conflict, choose **Review saved copy** to compare it with the other version. Choose **Keep both** to clear the review and leave the files in the project.

### Sync project settings

Before enabling [project settings](../start/projects.md#keep-settings-with-a-project) for a synced project, update Lode on every device that opens it. Create `.lode` from a linked desktop, select the whole project (the root folder) in the desktop upload selection, and leave `.lode` included. Sync transfers `.lode` independently of the attachment options. Let the desktop finish syncing before changing the settings on another device.

If devices make competing changes, Lode preserves a recovery copy rather than combining individual settings. On mobile, the settings are stored with the offline project data and included in its export.

To keep a desktop copy of `.lode` out of paid Sync, exclude it in **Review upload selection**. The exclusion stays in effect if the file is removed and later recreated. To use different preferences on one device while still receiving `.lode`, use **Use profile settings on this device** instead.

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

On mobile, choose **Keep offline** in **Attachments** for any file you’ll need without a connection. **Available offline** files open even after you restart Lode. **Needs internet** means you’ll need a connection to open or save that version. **Remove offline copy** frees space on the phone and keeps the cloud copy. If an attachment is waiting to upload, **Sync activity** shows its name alongside queued notes.

Open **Sync version history** from a synced note’s file or tab menu. You can also choose **Lode Sync → Version history** on desktop. Compare an older note version with the current cloud copy, or choose any two retained versions. Choose **Restore a file version** to review the version and where it will go. On desktop, the file’s historical contents and path become the new cloud version. On mobile, Lode restores earlier note text to the current path and queues it for sync. The review shows edits still waiting to sync.

Each synced file keeps its current copy and up to 15 previous revisions after cleanup. Sync keeps the five most recent previous revisions and one additional revision per UTC day for today and the previous nine days, when those days contain older changes. Previous revisions expire 30 days after replacement at the latest. [Cloud retention policy](https://lodenotes.com/sync/retention/).

## Back up or recover a synced project

In **Lode Sync**, open or unlock your cloud project. Choose **Download the current cloud copy** to save a ZIP of synced notes, folders, and attachments, including files you haven’t downloaded to this device. Review what’s included, then choose where to save the ZIP. Queued local edits stay in the original project.

On mobile, **Sign out on this device** first shows how many changes are only on this phone. Choose **Export local ZIP** for any project you want to keep accessible after signing out. This works offline and includes saved notes, folders, and attachments stored on the phone. Sign back in to the same account to see its offline projects again.

Choose **Recover a project from a date** to see available daily backups. Pick a date and review the counts of notes, attachments, and folders. On desktop, choose the destination folder before confirming. On mobile, the separate local copy appears in **Projects**. The review lists queued edits so you can see which changes will stay in the original project.

Lode creates one encrypted backup per UTC day after the project starts syncing, while the account has active Sync access. Lode holds backups for up to seven days. Revisions and attachments still held by backups count toward Sync storage. You can access existing backups during the read-only grace period until they expire. Deleting the cloud project removes access to its backups.

## Sync changes in Lode v1.6.2

These features require Lode v1.6.2 and a compatible Sync service.

- **Writing defaults.** While signed in, open **Settings → Lode Sync → Writing defaults** and enable **Sync writing defaults on this device**. This shares your default view for new note tabs and your Markdown lint preference with other devices where you opt in. The two preferences are stored with your account.
- **Verify Sync.** Use **Verify Sync** on a desktop or mobile project’s status card to check the local Sync index against the current cloud index. Lode fetches missing or newer records through the normal download and conflict workflow. Files whose indexed revisions already match skip the download.
- **Attachment uploads.** Open **Sync activity** for per-file progress. Interrupted uploads can resume from confirmed progress when the transfer is still available.
- **Overlapping note edits.** Open the original note and choose **Resolve conflict**. Preview a saved copy or compare it with the original. Use **Keep this version** to put the selected text at the original path, **Keep both** to retain separate notes, or **Save a merged version** to save your edited Markdown. With several copies, **Keep all versions** preserves them all. Discarded content goes to Lode Trash on the device where you resolved it.

## Understand encryption, pausing, and cancellation

Lode encrypts names, paths, and contents before upload. The service can see account information, opaque IDs, item types, sizes, and timing. Local notes stay readable on disk. Resetting sign-in doesn't recover encrypted copies.

- **Pause Sync on this device** stops uploads and downloads for the selected project here. Your saved files, cloud access, and syncing on other devices continue. Review uploads again after resuming.
- **Disconnect this project on this device** removes this folder's link to an unavailable cloud project. Your notes and attachments stay on this device. To sync that folder again, set up Sync and approve a fresh upload review.
- **Delete cloud project…** immediately ends access to that project's cloud files, history, and backups on every device. Files already saved on each device stay there. Choose **Download the current cloud copy** beside deletion first. Setting up Sync again requires a fresh upload review.
- **Manage or cancel subscription** opens the billing portal. Cancellation stops renewal for every device on your account. After the trial or paid period ends, cloud copies are read-only for 15 days after an unpaid trial or 60 days after paid access. Local files stay available. Find the exact **Cloud export deadline** in Lode Sync. Resubscribing before expiry lets previously approved folders upload again. After expiry, set up Sync and review uploads again. [Cloud retention policy](https://lodenotes.com/sync/retention/)
