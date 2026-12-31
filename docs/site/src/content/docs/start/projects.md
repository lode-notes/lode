---
title: Open, move, and back up projects
description: Open or move a folder of Markdown notes and attachments, save portable project settings, and back up or restore a Lode project as a ZIP.
sidebar:
  label: Projects and local files
---

A project is a local folder. Lode stores notes as `.md` files and keeps attachments in the same folder tree.

To move or protect the whole folder, see [export, schedule, and restore project ZIPs](../notes/file-recovery.md#back-up-a-project-as-dated-zips).

## Open or switch projects

In Lode Desktop, choose **Open project** on the left. Select a recent project to reopen it directly, or choose **Open folder…** to select an existing notes folder or an empty one. Star any project to keep it in **Favorites**. Lode may ask once for access to a folder it hasn’t remembered on this device.

If your notes are in another app, see [Move notes into Lode](../import-export/migrate-notes.md) for export and conversion steps.

Choose **Open in new window…** to select a folder while you keep working in your current project. To open the same folder again, use **Open current project in new window** beside the current project. Recent and favorite projects also have an **Open in new window** button beside their names.

Run **New window** from the command palette to open a fresh project picker. Starting the Lode executable again while it is already running also opens a fresh picker. Each window has its own tabs and panes. Windows with the same project share the files on disk, so conflicting edits to the same note use Lode’s normal save-conflict handling.

Use the **…** button beside a recent or favorite project to **Show in file manager**, **Copy path**, or **Forget project**. Forgetting removes the entry from Recent projects and Favorites without closing the project or deleting its files.

Press **Ctrl+K** (**⌘K** on macOS) and type the name of a recent desktop project, a project stored on your phone, or a saved workspace. Choose the **Projects** filter to narrow the results. Choosing a workspace opens its project and restores its saved tabs, panes, note views, and sidebar settings. Use **Save current workspace** to name a layout.

Lode updates **Files** automatically when files and folders change on disk. You can run **Refresh project** from the command palette to rescan immediately. Rename or move notes from the **Files** context menu to update links. To fix links left behind, use [Repair broken links](../notes/links.md#repair-broken-links).

Run **Reveal active file in project tree** in the [command palette](../settings/keyboard-shortcuts.md) to locate the focused pane’s file in **Files**. **Go to parent folder** takes you to its containing folder or the project root. In Lode Desktop, **Reveal active file in system file manager** finds the file outside Lode, and **Open project folder** opens the project root.

Use [Lode Web Clipper](../import-export/web-clipper.md) to save a page or selection from your browser directly into this folder as a Markdown note.

Desktop builds after v1.6.1 can reopen the last project at startup. You can also open the file picker from the tab dropdown.

## Open a file outside a project

Choose **Open file** from the command palette to open a file without opening its folder as a project. Lode previews Markdown and common UTF-8 text formats up to 2 MiB, JPEG, PNG, WebP, and GIF images up to 16 MiB, PDF up to 100 MiB, and Word `.docx` up to 25 MiB. Standalone Markdown previews don’t load linked files or remote media.

On desktop, **Open project → Open files** lets you browse or reopen a recent file. Windows also supports dropping a file from File Explorer into the picker. Use your file manager’s **Open with** for Markdown if it lists Lode, or pass a file path to the executable, including the portable build. For other file types, choose **Open in default app** when offered.

Markdown files opened this way go to their own window unless they belong to an open project, in which case Lode opens a project tab. Opening the same standalone file again brings its window forward.

Loose files open read-only. On desktop, for Markdown and supported text files, use **Edit original** and confirm to unlock editing, then choose **Save original** to write changes. If another app has changed the file, Lode keeps your draft and refuses to overwrite the disk version. Copy your draft before choosing **Reload from disk**. You can skip the editing confirmation for future files and restore it with **Ask before editing again**. On Android and iPhone, loose files stay read-only.

To copy a Markdown file, choose **Import into project**, select a folder in the open project, and choose **Import copy**. If no project is open, choose **Open a project to import** first. If the destination name is taken, Lode adds a number such as `README (2).md`. The copy uses the file’s last saved text; linked files are not copied.

## Ignore generated files and folders

Create a plain UTF-8 file named `lode.ignore` at the root of your local project. Add one [Git-style pattern](https://git-scm.com/docs/gitignore#_pattern_format) per line:

```text
# Skip build folders anywhere in the project
build/
# Skip this folder only at the root
/dist/
# Skip generated notes, but keep the root index
*.generated.md
!/index.generated.md
```

Patterns are case-sensitive. Use `/` in paths, even on Windows. To keep a file inside a folder, ignore the folder's contents (for example, `/reports/*`), then add an exception such as `!/reports/README.md`. Git-style rules cannot bring back a file when its parent folder is itself excluded.

Matching items are left out of **Files** and project search, and Lode skips scanning excluded folders during normal browsing. Rules update after you save the file, or you can run **Refresh project** to apply them immediately. Keep `lode.ignore` with the project when you copy or share it. You can remove it to restore the default listing. Lode applies rules from a regular UTF-8 file up to 64 KiB.

The rules are separate from **Hide folder**, Git, and sync settings. They do not delete files or change what your sync service or project backups copy. Attachment checks still consider references from ignored notes.

## Folder notes

When you use **New folder**, Lode adds a blank Markdown note with the same name, such as `Projects/Projects.md`. Turn off **Automatically create folder notes** in **Settings → Project files** to skip this step for new folders.

Click a folder name to open its note. Click the arrow or double-click the name to expand or collapse the folder. If the folder has no note, a single click on the name expands or collapses it.

For an existing folder without a note, choose **Create folder note** from its menu. You can start with the folder’s default template or choose a different template. Run **Create missing folder notes** from the command palette to add blank notes across the project.

Run **Open containing folder note** from the command palette to open the folder note for the current file. From a folder note, the same command opens the parent folder’s note when one exists.

Folder notes appear on their folder rows in **Files**. To work with the Markdown file directly, use **Reveal folder note file** from the folder menu or switch on **Select files**.

## Browse notes with folder previews

Turn on **Folder previews** in the **Files** toolbar, or right-click a folder and choose **Preview notes in folder**. The list shows the notes directly in that folder, with a short excerpt and the last modified date when available. Click a note to open it. On narrow windows, previews appear below the file tree.

## Jump to a project path

In **Files**, click a folder name in the address bar to reveal it in the tree. Use **Go to project path** to type a path like `/Research/Field notes.md`. Choose a match to open a file or reveal a folder. Run **Jump to sibling folder** to search folders next to the current one.

## Organize bookmarks

Right-click a file or folder in **Files** and choose **Bookmark file** or **Bookmark folder**. Opening a folder bookmark reveals it in Files. In **Bookmarks**, choose **New group** to make a group, then drag entries into it or use **Move…** to nest and reorder them. Removing a group keeps its contents. Use **Import…** to [bring over Obsidian note bookmarks](obsidian.md).

## Sort files by folder

The **Sort files and folders** button sets the project default. Open a folder’s menu and choose **Sort this folder** to give its immediate children a different order. For example, sort a journal by **Date created (newest)** and a reference folder by **Name A–Z**. Choose **Use project sort** to restore the default for that folder. The project root has its own **Sort project root** menu.

Choose **Manual order** to arrange rows yourself. Drag to the top or bottom edge of a sibling row, or use **Move up in folder** and **Move down in folder** from the row menu. Dropping in the middle of a folder still moves the item into that folder. Lode remembers the manual order in this project’s local preferences without changing filenames or note contents. New items appear after the saved rows.

## Move, rename, or archive selected files

In **Files**, Ctrl-click (Cmd-click on Mac) to add or remove files and folders. Shift-click selects the visible rows between the last clicked item and the current one. You can also use the **Select files** button to show checkboxes.

Right-click a selected row or open **Selection actions** to move, bookmark, copy project paths, or trash the selection. Move and Trash handle a selected folder and its contents together, even if some of its children are also selected. Opening a folder bookmark reveals it in **Files**. When moving a folder, Lode keeps its open tabs and updates links if automatic link updates are enabled. In projects managed by Lode Sync on mobile, bulk deletion supports Markdown notes.

For files only, run **Rename files by pattern** or **Archive files** from Ctrl+K. With no selection, these commands use the file in the focused pane. You can also select file results directly in the palette and use its batch actions.

For a move, choose a destination folder. For a pattern rename, use `{name}` for the original name and `{n}` for the number in path order, as in `{n} - {name}`. Lode keeps the extension. Archiving moves the files into the project’s **Archive** folder and creates it when needed. Review the destination paths and any collisions before applying.

## Split or merge notes

Select Markdown and run **Extract selection to a new note**, or use the scissors button on an Outline heading to extract its whole section. Choose a name and folder. Lode leaves a link in the source, updates links to moved headings, and adjusts relative attachment paths.

To create several notes, select complete items from one Markdown list and run **Turn list items into linked notes**. Each selected item becomes a note, including its nested content. The original list links to the new notes. Use **Undo last project change** to reverse the extraction.

Run **Merge note into another note** from the palette or Files menu. Choose a destination, select **Append** or **Prepend**, and review the result. Lode updates links, adds suffixes to conflicting incoming headings, and moves the source to **Lode Trash**. [Undo a project-wide change](../notes/file-recovery.md#undo-a-project-wide-change)

## Move a project to another computer

1. Let Lode finish saving, then copy the entire folder or run **Export project archive** in the installed app to save it as a ZIP. Both preserve relative paths.
2. Unzip the archive if you made one. On the new computer, select the project folder with **Open project**.
3. If the project has a `.lode` file, its saved project preferences load when you open the folder. To carry over your separate app profile, run **Export settings** from Ctrl+K or **Settings → Backups**, then **Import settings** on the new computer. Import replaces the profile after confirmation. Check saved project paths afterward.

## Keep settings with a project

Open **Settings → Project files → Save settings in project**. Lode copies the current appearance, editor preferences, keyboard shortcuts, link and new-note defaults, and file tree and attachment location settings into a `.lode` file at the project root. Changes to those settings in this project then save there. Projects without a `.lode` file continue using their app profile.

Copy the entire folder, including `.lode`, to move or share a project's setup. Project ZIP archives include it, and you can track it in Git. Installed themes and snippets, plugin code and permissions, credentials, bookmarks, saved workspaces, and the current window layout stay in the app profile. If `.lode` selects an installed theme, install that theme separately on each device.

For a read-only folder or a device that needs a different setup, select **Use profile settings on this device**. This leaves `.lode` in place for other devices. To reset the project for everyone, back up and remove `.lode` from the project root. See [Lode Sync project settings](../settings/sync.md#sync-project-settings) for shared projects.

## Sync a project with Nextcloud

If you already have a Nextcloud server, you can use its [desktop client](https://docs.nextcloud.com/server/stable/user_manual/en/desktop/index.html) to sync a project between Windows, macOS, and Linux. Sign in to Nextcloud there; no Lode Sync account is needed.

1. On the computer with the current project, finish saving your notes and make a [project ZIP backup](../notes/file-recovery.md#back-up-a-project-as-dated-zips). Copy the project into a dedicated folder inside your local Nextcloud sync folder. Keep notes and attachments together so relative links still work. If Nextcloud already has the project you want to use, skip the copy and sync that folder instead.
2. On each desktop, sync the same Nextcloud folder and wait for the first sync to finish. If the client uses virtual files, mark the entire project folder as available offline so notes and attachments are downloaded.
3. In Lode, choose **Open project → Use a Nextcloud folder → Open synced folder…** and select the downloaded project folder. If you copied a project into Nextcloud, use that copy for future edits. On the second desktop, let Nextcloud download the project instead of uploading another copy.

Check the Nextcloud desktop client for transfer status and errors. If two devices change the same file before syncing, Nextcloud can keep a [conflicted copy](https://docs.nextcloud.com/server/stable/user_manual/en/desktop/conflicts.html) on the computer where it detected the conflict. Compare both files on that computer before removing the copy. If a change arrives while you have an unsaved Lode draft, review Lode’s outside-edit prompt before choosing a version.

Use one sync service per project. Deletes can propagate, so keep dated ZIP backups outside the synced project. See the [self-hosted sync FAQ](../settings/self-hosted-sync.md#faq) for mobile limits and how encryption differs from Lode Sync.

## Sync a project with Syncthing

Use Syncthing to sync between desktops. Open its web interface on each computer, usually at [localhost:8384](http://localhost:8384). No Lode plugin or account is needed. See the [self-hosted sync FAQ](../settings/self-hosted-sync.md#faq) for mobile limits and how encryption differs from Lode Sync.

1. On the desktop with the current project, finish saving and run **Export project archive** in Lode to save a ZIP outside the project. Run **Open project folder** from the command palette to find the folder to share. Use one sync service per project: keep this folder outside other synced folders and leave Lode Sync off for it.
2. In Syncthing on each desktop, choose **Actions → Show ID**. On each, choose **Add Remote Device**, paste the other desktop’s ID, and save. Check that both devices show as **Connected**.
3. On the first desktop, choose **Add Folder** and set **Folder Path** to the project folder. Leave the folder type at **Send & Receive**. Under **Ignore Patterns**, tick **Add ignore patterns**, then save and paste the block below when prompted. Set up file versioning as described below. Then open **Edit → Sharing** for the folder, select the second desktop, and save.
4. On the second desktop, accept the folder offer. Keep the same **Folder ID** and choose a new or empty local folder for **Folder Path**. Apply the same ignore and versioning settings. Let Syncthing download the project instead of copying an existing project into that folder.
5. When Syncthing shows the folder as **Up to Date** on both desktops, choose **Open project → Open folder…** in Lode on the second desktop and select the downloaded folder. To check both directions, create a disposable note on the first desktop, then edit it on the second and wait for the edit to arrive on the first.

### Ignore patterns to copy

Paste these into the project folder’s **Ignore Patterns** in Syncthing on every peer. Syncthing saves the rules in a local `.stignore` file and does not send that file to other peers. If you already have rules, keep them and check for earlier rules that would override these.

```text
.git
/Lode Trash
._lode-save-*
lode-save-*.tmp
(?d)(?i).DS_Store
(?d)(?i)Thumbs.db
(?d)(?i)desktop.ini
```

These rules keep Git metadata, Lode’s project trash and temporary saves, and desktop-generated files local. Notes and attachments still sync. Trashing a note in Lode removes it from the shared folder on other peers; the Lode Trash copy stays on the desktop that trashed it. Syncthing manages its own `.stfolder` and `.stversions` directories.

### Keep and restore earlier versions

On each peer, open the folder’s **Edit → File Versioning**. Choose **Simple File Versioning**, set **Keep Versions** to `5` and **Clean out after** to `30` days, and leave **Versions Path** blank. Syncthing keeps up to five previous copies per file in that peer’s `.stversions` folder and cleans out versions older than 30 days.

Versioning archives files when an incoming change replaces or deletes them. To try it, delete the disposable note on the first desktop after it has synced to both. Wait for the deletion to arrive, then open the folder on the second desktop in Syncthing, choose **Versions**, and restore the note. The restored note syncs back to the first desktop. Keep dated ZIP backups outside the shared folder for an independent copy.

The ignore rules and version recovery were tested with Syncthing 2.2.0 on Windows.

### Use a NAS as an always-on peer

If the desktops are rarely online together, pair your NAS’s Syncthing installation with both desktops. From the first desktop, share the existing project folder with the NAS and accept it into a dedicated empty folder on NAS storage. On the NAS and the second desktop, open **Edit → Sharing** for the project and select each other. Reuse the same **Folder ID** on all three devices. Use **Send & Receive** on the NAS so it can pass changes between desktops, and apply the same ignore patterns and versioning settings there. Use a NAS you trust with readable copies of your notes and attachments.

Before switching desktops, let the first finish syncing to the NAS. Wait for the second to catch up before editing. Without an always-on peer, both desktops need to be online together long enough to exchange changes.

### Handle simultaneous edits

Check transfer status and errors in Syncthing. If both desktops edit the same note before syncing, Syncthing can create a `sync-conflict` copy. Compare it with the current note, merge the changes you want, then remove the conflict copy. If Lode flags an outside edit while you have an unsaved draft, compare the versions before choosing what to keep. Use **Refresh project** from Lode’s command palette if the file list hasn’t caught up after Syncthing finishes.

## Back up notes and preferences separately

| Data | Backup |
| --- | --- |
| Markdown notes, templates, attachments, and `.lode` project settings | **Export project archive**, [schedule full project ZIPs](../notes/file-recovery.md#schedule-zip-backups-on-desktop), or copy the whole folder |
| App profile preferences, project paths, bookmarks, and saved workspaces | **Export settings** |
| Previous versions and drafts | Recover a copy in [File Recovery](../notes/file-recovery.md) |

A settings export backs up the app profile. Use a full project ZIP to save notes, attachments, and `.lode` together. To recover a project, [restore its ZIP to a new folder](../notes/file-recovery.md#restore-a-project-from-zip).

To keep a copy off this computer, see [Copy project backups off-device with rclone](../notes/file-recovery.md#copy-project-backups-off-device-with-rclone).
