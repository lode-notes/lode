---
title: Official and community plugins
description: Enable bundled tools, download official plugins, or browse the community plugin store.
sidebar:
  label: Official and community plugins
---

Install bundled features such as [Tasks and Planning](../workflows/tasks.md), [Visual Workspace](../workflows/visual-workspace.md), or [Offline Charts](../workflows/charts.md) under **Settings → Official plugins**. Run their commands from the command palette.

Under **Official downloads**, choose **Browse official** on desktop to find plugins published by Lode, including [Lode AI](https://github.com/lode-notes/official-plugins/tree/main/lode-ai). Install the plugin and enable it for the current project. If you use Lode AI, review the note context before sending it to a provider.

## Project Terminal

Project Terminal is in development for Windows, Linux, and macOS. It opens a shell in your project folder.

Once released, install it from **Settings → Official plugins → Browse official**. Enable it for the project, then run **Open Project Terminal** from the command palette. [Follow development on GitHub](https://github.com/lode-notes/official-plugins/pull/1).

## Plugin platform support

| Plugin | Windows, Linux, and macOS | Android and iPhone |
| --- | --- | --- |
| [Daily Notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note) | Available | Available |
| [Clean Paste](../import-export/paste.md) | Available | Available; use system Paste |
| [Tasks and Planning](../workflows/tasks.md) | Available | Available |
| [Flashcard Review](../workflows/flashcards.md) | Available | Available |
| [Offline Charts](../workflows/charts.md) | Available | Available |
| [Visual Workspace](../workflows/visual-workspace.md) | Available | Available |
| [Import Inbox](../workflows/import-inbox.md) | Available | Available; watches a folder inside the local project while Lode is active |
| [Reading Highlight Sync](../workflows/reading-highlights.md) | Available | Available; reads exports inside the local project while Lode is active |
| [Vault Publish](../import-export/publish.md) | Available; exports a folder | Available; exports a ZIP |
| [Vault Git](../workflows/git.md) | Available with Git on `PATH` | Not available |
| Downloadable official and community plugins | Available | Not available |

## Install and enable a community plugin

Community plugin packages can be installed and enabled on Windows, Linux, and macOS only.

1. Open **Settings → Community plugins** to browse the store. Search by name, author, or keyword and select a listing for details.
2. Turn on community plugins. Choose **Install** or **Install from file** for a `.lode-plugin` package. Installing doesn't run the plugin.
3. Toggle the plugin on for the open project and review its permission prompts. Only enable plugins you trust. A catalog listing is not a code audit.

Packages and plugin settings are shared by the app profile. Access is per project. Check for updates manually; Lode keeps the last version for rollback. Choose **Remove** to uninstall a package or relaunch with `--safe-mode` to disable downloaded plugins temporarily.

The **Community plugins** category in the command palette lists installed commands and explains missing project access. Highlight an eligible command to assign a keyboard shortcut. The shortcut runs only in projects where the plugin is allowed.

To make a plugin, start with [Build a plugin](build-a-plugin.md). Publish it from your own repository, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) for the community store.
