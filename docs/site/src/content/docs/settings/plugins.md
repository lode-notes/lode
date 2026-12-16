---
title: Official and community plugins
description: Enable bundled tools, check what’s in the plugin catalogs, or install a plugin from a file.
sidebar:
  label: Official and community plugins
---

Install bundled features such as [Tasks and Planning](../workflows/tasks.md), [Visual Workspace](../workflows/visual-workspace.md), [Note Relationships](../notes/links.md#navigate-note-relationships), or [Offline Charts](../workflows/charts.md) under **Settings → Official plugins**. Run their commands from the command palette.

The [official catalog](https://github.com/lode-notes/official-plugins) and [community catalog](https://github.com/lode-notes/community-plugins) are both empty.

[Lode AI](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) is source available. See its README to build and test it locally. Review the note context before sending it to a provider.

## Project Terminal

Project Terminal is in development for Windows, Linux, and macOS. It opens a shell in your project folder.

Once released, install it from **Settings → Official plugins → Browse official**. Enable it for the project, then run **Open Project Terminal** from the command palette. [Follow development on GitHub](https://github.com/lode-notes/official-plugins/pull/1).

## Plugin platform support

| Plugin | Windows, Linux, and macOS | Android and iPhone |
| --- | --- | --- |
| [Daily Notes](../notes/templates-and-journal.md#open-a-daily-or-weekly-note) | Available | Available |
| [Clean Paste](../import-export/paste.md) | Available | Available; use system Paste |
| [Tasks and Planning](../workflows/tasks.md) | Available | Available |
| [Frontmatter Migrations](../notes/properties-and-bases.md#change-a-property-across-the-project) | Available | Available |
| [Inline Properties](../notes/properties-and-bases.md#edit-properties-in-a-note) | Available | Available |
| [Project Icons](appearance-and-layout.md#project-icons) | Available | Available; use the file actions menu |
| [Flashcard Review](../workflows/flashcards.md) | Available | Available |
| [Offline Charts](../workflows/charts.md) | Available | Available |
| [Visual Workspace](../workflows/visual-workspace.md) | Available | Available |
| [Note Relationships](../notes/links.md#navigate-note-relationships) | Available | Available |
| [Import Inbox](../workflows/import-inbox.md) | Available | Available; watches a folder inside the local project while Lode is active |
| [Reading Highlight Sync](../workflows/reading-highlights.md) | Available | Available; reads exports inside the local project while Lode is active |
| [Project Publish](../import-export/publish.md) | Available; exports a folder | Available; exports a ZIP |
| [Project Git](../workflows/git.md) | Available with Git on `PATH` | Not available |
| Plugin packages | API v15, including trusted plugins | API v15 packages that declare mobile support |

## Install and enable a community plugin

You can install a `.lode-plugin` package that uses API v15. Older installs stay visible in **Installed**. Update them to a v15 release and review project access again. On Android or iPhone, choose a release that declares mobile support.

1. Open **Settings → Community plugins** and turn on community plugins.
2. Choose **Install from file** and select the package. Installing doesn't run the plugin.
3. Review **Installed → Project access**, then toggle the plugin on for the open project. The confirmation shows the access you’re about to allow. Enable the plugin or cancel to leave it off.

Lode builds the access table from the validated package, including offline file installs. Each row shows the full scope of a grant or the data passed to a declared hook, such as pasted text. The table shows which capabilities are allowed, off, or will become available when you enable the plugin. Trusted plugins can run with Lode’s app-window privileges and need explicit approval for each release.

The table cannot predict every behavior. Lode does not vet community plugins for security. Check the author and review the source before enabling a community plugin.

Packages and plugin settings are shared by the app profile. Access is per project. When you install from a catalog, Lode resolves compatible dependencies from the install catalog, participating installed catalogs, and the official catalog when available. Each dependency needs project access. Catalogs listing several releases show a release picker. The updater checks candidates across enabled sources together. File imports use installed providers. Use **Installed → Check for plugin updates** for a manual check or turn on **Automatically update catalog plugins** for background checks while Lode is open. Lode keeps the prior release for rollback. Rolling back skips that release during background checks until a newer release arrives. Choose **Remove** to uninstall a package or relaunch with `--safe-mode` to disable downloaded plugins temporarily.

Plugins can contribute tabs, settings pages, dialogs, file-tree commands, attachment viewers, Markdown syntax, Bases views, and graph panels. Sandboxed editor commands can read the current Markdown editor or change its text and selections in one undoable edit with the corresponding editor grants. Durable jobs resume in the project after reopening Lode. Trusted plugins can add live Bases layouts and settings, custom formulas, and node colors and layouts in Visual Workspace. Trusted desktop plugins can also change the interface, register CodeMirror extensions, add file viewers and dynamic widgets, mount folders you select, and request permanent deletion. Background writes, process execution, HTTPS access, and trusted access start off. **Installed** shows recent logs and reports missing or incompatible dependencies. See the [compatibility matrix](plugin-compatibility.md).

Plugins can add inline directives with formatted Markdown. With trusted access, they can customize those directives’ HTML and add behavior to individual nested note embeds. See [Build a plugin](build-a-plugin.md).

Trusted plugins can show commands and menu actions based on your current selection or clicked item, provide editor suggestions, and add interactive settings, dialogs, and tabs. Custom tabs can retain their state while you switch tabs or move between panes. Plugin settings appear under the plugin’s **Settings** button in **Installed**.

The **Community plugins** category in the command palette lists installed commands and explains missing project access. Highlight an eligible command to assign a keyboard shortcut. The shortcut runs only in projects where the plugin is allowed.

Trusted desktop v7 plugins can request permission to remember a folder you select. A saved mount is specific to the current project and exact plugin release. Review read and write access or revoke an entry under **Installed → Project access → Saved external folders**.

Sandboxed v14 plugins can resolve links, read Markdown source ranges, and react to file and note cache changes with project read access. Plugins with modify access can update structured frontmatter. Undo these edits with **Undo last project change**. Changes made from lifecycle hooks also require background-write access. See [Build a plugin](build-a-plugin.md).

Trusted v11 plugins can ask to read a folder you select on Android or iPhone for the current session. They can also store secrets in your device credential store. On Windows, Lode asks before scheduling a plugin job that can open the app. Desktop CLI and system links show a confirmation before passing the request to an approved plugin in the open project. Review these capabilities under **Installed → Project access**.

To make a plugin, start with [Build a plugin](build-a-plugin.md). Publish it from your own repository, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) for the community store.
