---
title: Self-hosted sync with Nextcloud or Syncthing
description: Sync Lode projects between desktops with Nextcloud or Syncthing, and understand the limits for mobile, encryption, and backups.
sidebar:
  label: Self-hosted sync
---

You can use **Nextcloud or Syncthing to sync a Lode project between Windows, macOS, and Linux desktops**. Neither setup syncs a project with Lode on Android or iPhone. You don’t need a Lode account or a paid subscription for either desktop setup.

On each desktop, Lode opens a local copy of the same project folder. Lode saves Markdown notes and attachments there; the sync client transfers those files. Check the sync client to see whether a transfer has finished or failed.

If you [save settings with the project](../start/projects.md#keep-settings-with-a-project), make sure the root `.lode` file is included in the sync client's transfers. Check any rules that skip hidden files and verify that `.lode` arrives on the second computer before editing settings there. For Nextcloud virtual files, keep the whole project available offline, including `.lode`.

## Nextcloud

Use the Nextcloud desktop client on each computer. The computers sync through your Nextcloud server, so they don’t need to be online at the same time. Keep the entire project folder available offline, especially if the client uses virtual files.

[Set up Nextcloud in Lode](../start/projects.md#sync-a-project-with-nextcloud)

## Syncthing

Use Syncthing to share the project folder directly between desktop peers. No central server is required. If the desktops are rarely online together, an always-on peer such as a NAS can hold a copy and pass changes between them.

[Set up Syncthing in Lode](../start/projects.md#sync-a-project-with-syncthing), including ignore patterns and file versioning.

## FAQ

### Why does folder sync only work between desktops?

On desktop, Lode can open and edit the same local folder that Nextcloud or Syncthing watches. On Android and iPhone, you can edit notes offline as usual, but your local project lives in Lode’s own app storage.

Mobile apps need permission to access folders outside their own storage. For example, Android’s folder picker grants access through Android’s document APIs rather than handing Lode an ordinary folder path. Lode doesn’t currently support opening those folders as editable projects or connecting directly to Nextcloud over WebDAV. Installing a sync client on your phone doesn’t link that client’s files to your Lode project.

### Can I move a project to my phone without a subscription?

Yes. Export the project as a ZIP on desktop and choose **Projects → Import ZIP** on your phone. You can edit the imported project, but it’s a separate copy. To bring edits back, export a ZIP from the phone and compare the files with your desktop project before replacing anything.

For automatic mobile sync, [paid Lode Sync](sync.md#open-a-synced-project-on-mobile) transfers changes directly from Lode using its hosted service. Check the [platform availability table](sync.md) for your devices.

### Do these setups have the same end-to-end encryption as Lode Sync?

No. These folder setups transfer ordinary Markdown and attachments as files. HTTPS protects transfers to a Nextcloud server, but the server can read the files in the setup described here. Syncthing encrypts transfers between peers, but a standard receiving peer, including a NAS, stores readable copies.

With Lode Sync, the app encrypts synced content before upload and decrypts it on your devices. The hosted service stores encrypted content and can’t read your notes or attachments. That protection doesn’t carry over to ordinary folders synced by another tool.

### What if two desktops edit the same note?

Nextcloud and Syncthing can create a conflict copy when both computers change a file before those changes sync. Compare the copies and keep the edits you want before deleting either one. If Lode shows an outside-edit prompt while you have an unsaved draft, review both versions before choosing what to keep. Before switching computers, let the first finish syncing and wait for the second to catch up.

If the client creates a conflict copy of `.lode`, Lode reads only the file named `.lode` at the project root. Back up both copies, then put the version you want at that exact path. Run **Refresh project** if the new settings have not appeared after sync finishes. If Lode reports that the file changed on disk while you were saving settings, it reloads the on-disk version; review it before reapplying your change.

### Can I use two sync tools on the same project? Do I still need backups?

Use one sync tool per project, including Lode Sync. Different tools can try to apply changes to the same files at the same time. Sync also passes along deletions, so keep [dated ZIP backups](../notes/file-recovery.md#back-up-a-project-as-dated-zips) outside the synced folder. The separate app profile and installed plugins stay on each device.
