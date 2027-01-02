---
title: Track note history and schedule Git backups
description: Use the free Project Git plugin to review changes and schedule backups of committed notes to your own Git remote.
sidebar:
  label: Project Git
---

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

Lode Desktop can clone a repository from the project picker with Git installed. For the changes and history views, install **Project Git** from **Settings → Official plugins** and enable it for your project. Allow project changes to restore note revisions, stage files, commit, and sync.

With Git on your `PATH`, open the repository root as a project and run **Open Project Git**. For a new repository, click **Initialize Git**. Commits use your Git author name and email.

## Clone a project from Git

In **Open project**, choose **Clone from Git…**. Enter the HTTPS or SSH remote and a new folder name. Choose **List branches** to see the remote's branches and its default. You can also enter a branch name. Choose where to create the folder. Git uses the credentials configured on your desktop.

## Bring saved files into a Git clone

Open your original local project and choose **Open project → Clone and bring local files…**. Enter the remote and choose a new folder. You can use this for recovery or to bring existing notes into a remote with its own history.

The review skips identical files and selects new files. Select a collision to keep the local file in **Recovered local files** beside the remote version. Review links and attachments after copying. Then use Project Git in the clone to stage, commit, and push the files you want.

The review includes the root `.lode` if it is recognized as a Lode settings file. If the clone already has a different `.lode`, selecting the collision saves the local copy under **Recovered local files**. Only the root file is active.

Choose **Recover Git history** during the review to bring across the original checkout’s commits and local branches. In the clone, open **Project Git → Recovered history** to inspect those commits or copy text from a historical note. Recovered history stays local until you deliberately use it in a branch.

## Review and commit changes offline

With Project Git enabled, the desktop project picker shows each project's current branch or detached commit. The **Files** tree marks staged, unstaged, untracked, and conflicted files. Hover over a badge for details. These indicators also work for linked worktrees.

Save your notes, then use **Changes** to inspect diffs, stage files, and commit. **History** shows commits reachable from the current branch. Merge diffs compare against the first parent. [File Recovery](../notes/file-recovery.md) is separate from Git history.

To share project preferences through Git, commit the root `.lode` file as UTF-8 JSON. Check ignore rules if it doesn’t appear in **Changes**. If it has merge conflicts, resolve them in Git or a text editor and stage the resulting valid JSON. Project Git’s Markdown conflict editor is for notes. If you want to keep an untracked `.lode` local to this checkout, add `/.lode` to `.git/info/exclude`.

While `.lode` has conflict markers, Lode keeps the last settings it successfully loaded for the open project. If you open the project with an unresolved file, Lode uses the app profile until `.lode` is valid again. If a checkout removes `.lode`, Lode returns to the app profile.

Run **Open Git diff for current note** to see working or staged changes for the focused note. Run **Open Git history for current note** to see commits for its current path on the checked-out branch. Select a commit to see the note’s diff. Choose **Compare two commits** to compare two revisions, including paths Git recognizes as renames.

With Project Git 0.2.0 or later, choose **Restore this revision**, then **Restore note** to replace the working copy of the note. In a two-commit comparison, choose **Restore From revision** or **Restore To revision**. You can also select an existing Markdown note from a commit in project-wide **History**. If your plugin version shows a restore preview, review the changes from the current working copy to the selected revision before confirming. Lode keeps the previous content in File Recovery. Stage and commit the change when you want to record the restoration in Git.

## Sync with a Git remote

Turn on **Settings → Project files → Show Git sync status in Files** to see whether saved files and commits match the last known upstream, or whether the last recorded sync failed or paused. The indicator uses local Git data, so it doesn't check for new remote commits. This setting is off by default and applies to this device.

For a new backup, stage and commit the files you want to send. Choose **Publish to an empty remote…**, enter the remote, then choose **Preview destination** to check it and review the commit before publishing. Publishing sends the branch's commit history.

For an existing repository with a fetched branch, choose **Connect upstream…** if the local branch has no upstream or the tracking branch is missing. Once connected, choose **Review and push…** to fetch the destination and review the outgoing commits, file changes, potential collisions, and local ignored paths. Choose what to stage in **Changes**, commit, then open a fresh review. A reviewed push sends the displayed commit and its history; edits you leave uncommitted stay local.

Choose **Sync** to fetch and fast-forward or push. If the branches diverge, use **Review branches** to see local-only and upstream-only commits. Choose **Review merge…**, then **Start merge**. Review the staged files, resolve any Markdown conflicts, and choose **Commit merge** before resuming. For unrelated histories, clone and bring local files. To recover a remote copy, use **Clone from Git…** and pick a different folder.

## Resolve a Markdown conflict

With Project Git 0.3.0 and a compatible desktop build, choose **Resolve** next to a conflicted Markdown note in **Changes**. Compare **Ours** and **Theirs** and edit **Result**, choose one side, or accept a deletion when one side deleted the note. Choose **Save and stage resolution**. Lode keeps the previous working text in File Recovery. The editor supports regular UTF-8 Markdown versions up to 512 KiB each.

After staging all resolutions in a merge, review the staged list and choose **Commit merge**. Continue a rebase, cherry-pick, or revert in Git.

## Commit saved notes after editing pauses

On a compatible desktop build, enable **Commit saved notes after editing pauses** in Project Git. With project write access, the plugin groups tracked Markdown notes saved in Lode into a local commit after 30 seconds without a save. Commit new notes manually the first time. Attachments, deletions, and external edits remain available for manual review.

The setting applies to the current project and branch on this device. It pauses during another Git operation or when changes are staged. To push those commits to a remote, configure a separate backup schedule below.

## Schedule free Git backups

**Automatic sync** runs on your desktop while the project is open, even with the Project Git panel closed. It uses your local Git installation and the remote you configure. The plugin is free and requires no Lode account.

1. Open **Project Git** in a branch with an upstream. Scheduling requires Project Git 0.3.0 and a Lode build with the scheduling integration.
2. Choose **Push only** to back up commits to your remote. Choose **Pull only** to bring remote commits into your project. Choose **Two-way** to let Git fast-forward whichever branch is behind.
3. Choose an interval, select **Enable schedule**, and confirm the branch, upstream, and remote URL. Lode shows the next run, last result, last successful run, last checked remote commit, and last push. Manual and scheduled pushes use the same status, even with automatic sync off. Use **Run now** for an immediate run with the saved direction.

Stage and commit the files you want to back up. Saved edits, staged edits, and untracked files stay on your device until you commit them. A run skips when there are uncommitted changes or an operation is in progress. Diverged branches pause the schedule for review, and changing the branch or remote requires a fresh confirmation. After resolving the issue in Git, select **Review and resume**.

Use Git directly for linked worktrees, custom helpers, hooks, or signed commits. Don't enroll a Git project in [Lode Sync](../settings/sync.md).
