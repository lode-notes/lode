---
title: Track note history with Project Git
description: Review diffs, stage and commit changes, and sync a Markdown project with a Git remote.
sidebar:
  label: Project Git
---

**Platforms:** Windows, Linux, and macOS. Not available on Android or iPhone.

Install **Project Git** from **Settings → Official plugins** on desktop and enable it for your project. Allow project changes to stage files, commit, and sync.

With Git on your `PATH`, open the repository root as a project and run **Open Project Git**. For a new repository, click **Initialize Git**. Commits use your Git author name and email.

## Review and commit changes offline

Save your notes, then use **Changes** to inspect diffs, stage files, and commit. **History** shows commits reachable from the current branch. Merge diffs compare against the first parent. [File Recovery](../notes/file-recovery.md) is separate from Git history.

Run **Open Git diff for current note** to see working or staged changes for the focused note. Run **Open Git history for current note** to see commits for its current path on the checked-out branch. Select a commit to see the note’s diff.

## Sync with a Git remote

Set an upstream and credentials in Git. Project Git needs one HTTPS or SSH URL for fetch and push. With a clean working tree, choose **Sync** and confirm the destination. Project Git fetches and fast-forwards or pushes local commits. If the branches diverge, reconcile them in Git and refresh the panel.

Use Git directly for linked worktrees, custom helpers, hooks, or signed commits. Don't enroll a Git project in [Lode Sync beta](../settings/sync.md).
