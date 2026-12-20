---
title: Track note history and schedule Git backups
description: Use the free Project Git plugin to review changes and schedule backups of committed notes to your own Git remote.
sidebar:
  label: Project Git
---

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

Install **Project Git** from **Settings → Official plugins** on desktop and enable it for your project. Allow project changes to restore note revisions, stage files, commit, and sync.

With Git on your `PATH`, open the repository root as a project and run **Open Project Git**. For a new repository, click **Initialize Git**. Commits use your Git author name and email.

## Review and commit changes offline

Save your notes, then use **Changes** to inspect diffs, stage files, and commit. **History** shows commits reachable from the current branch. Merge diffs compare against the first parent. [File Recovery](../notes/file-recovery.md) is separate from Git history.

Run **Open Git diff for current note** to see working or staged changes for the focused note. Run **Open Git history for current note** to see commits for its current path on the checked-out branch. Select a commit to see the note’s diff.

With Project Git 0.2.0 or later, choose **Restore this revision**, then **Restore note** to replace the working copy of the note. You can also select an existing Markdown note from a commit in project-wide **History**. Lode keeps the previous content in File Recovery. Stage and commit the change when you want to record the restoration in Git.

## Sync with a Git remote

Set an upstream and credentials in Git. Project Git needs one HTTPS or SSH URL for fetch and push. With a clean working tree, choose **Sync** and confirm the destination. Project Git fetches and fast-forwards or pushes local commits. If the branches diverge, reconcile them in Git and refresh the panel.

## Schedule free Git backups

**Automatic sync** runs on your desktop while the project is open, even with the Project Git panel closed. It uses your local Git installation and the remote you configure. The plugin is free and requires no Lode account.

1. Open **Project Git** in a branch with an upstream. If **Automatic sync** is missing, update Lode and Project Git to versions that support scheduling.
2. Choose **Push only** to back up commits to your remote. Choose **Pull only** to bring remote commits into your project. Choose **Two-way** to let Git fast-forward whichever branch is behind.
3. Choose an interval, select **Enable schedule**, and confirm the branch, upstream, and remote URL. Lode shows the next run and the last result. Use **Run now** for an immediate run with the saved direction.

Stage and commit the files you want to back up. Saved edits, staged edits, and untracked files stay on your device until you commit them. A run skips when there are uncommitted changes or an operation is in progress. Diverged branches pause the schedule for review, and changing the branch or remote requires a fresh confirmation. After resolving the issue in Git, select **Review and resume**.

Use Git directly for linked worktrees, custom helpers, hooks, or signed commits. Don't enroll a Git project in [Lode Sync beta](../settings/sync.md).
