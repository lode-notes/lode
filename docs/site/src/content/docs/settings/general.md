---
title: General settings in Lode
description: Change Lode’s interface language, pause network requests with Offline mode, control remote embeds, and configure Markdown note defaults.
sidebar:
  label: General settings
---

Open **Settings** from the tool rail or run **Open settings** from the command palette. Use **General** for app preferences, **Editor** for writing controls, and **Project files** for note defaults, links, folders, and attachments.

Use **Search settings** at the top of the window to find a control by name. Select a result to open its page and go to the matching setting.

In **General**, choose **Updates → Check for updates**. Updater-enabled Linux AppImage, Windows installer and standalone portable, and universal macOS builds can update in place. Choose **Download and update** or **Restart and update** when an update is already downloaded. [Install the first updater-enabled build](../start/install.md#update-lode) if needed.

Turn on **Automatically check for updates** to have Lode check once a day while online and notify you when an update is available. To also download updates in the background and install them quietly when you quit Lode, turn on **Automatically install updates**. If you installed via a store or package manager, use that channel for updates. Other desktop builds can open the GitHub release from Settings.

In **Desktop**, **Close to tray** and **Minimize to tray** are both off by default. When the system tray is available, **Close to tray** shows the tray icon while Lode runs and hides the last window when you close it. **Minimize to tray** hides a window when you minimize it. Use **Open Lode** in the tray menu to restore hidden windows or **Quit Lode** to exit while a window is open or hidden.

## Interface language

In **Settings → General → Interface language**, choose a language or select **System** to follow your device’s language preferences. The interface catalogs work offline. Labels with missing translations appear in English.

Available languages include Arabic, Bengali, Dutch, English, French, German, Hindi, Indonesian, Italian, Japanese, Korean, Polish, Portuguese, Russian, Simplified Chinese, Spanish, Thai, Traditional Chinese, Ukrainian, and Vietnamese. Arabic uses a right-to-left interface. Note text follows its own direction.

Windows setup can set the initial language for a fresh profile. The portable build offers a first-launch picker. See the [v1.6.1 release notes](../start/whats-new.md#lode-v161) for expanded translation coverage.

## Offline mode and remote media

Lode starts in **Offline mode** by default. Turn it off in **Settings → General → Network** to use network features such as Sync, update checks, plugin catalogs, and plugin requests handled by Lode. Your choice applies across app windows and persists across restarts. Local editing, search, and attachment previews work offline.

Turn on **Allow remote media** to load supported HTTPS images, audio, and video embedded in your notes while online. This option is off by default. Lode fetches media without cookies or a referrer. The host must allow the request, serve a matching media type, and return no more than 32 MiB. Offline mode pauses these embeds even when remote media is allowed.

## Crash reports

After a supported crash, Lode may ask on the next launch whether to send a diagnostic report. The prompt shows the report before you decide. It excludes notes, file paths, project names, credentials, and raw error messages. Choose **Do not send** to delete it. **Send report** allows delivery of that individual report, including in Lode’s Offline mode. If the device has no network connection, the report stays local until delivery can be retried.

## Editor and menus

Open **Settings → Editor** for writing and caret preferences.

- Set **Editor → Numbered list style** to choose list markers in Live Preview and Read. [Edit nested lists](../notes/editing.md#edit-nested-lists)
- **Auto-close Markdown pairs** is on by default. Turn it off if you prefer to type closing brackets, formatting markers, and fences yourself. **Preview table pastes** is off by default. [Paste into tables](../import-export/paste.md)
- Turn on **Editor → Markdown linting** to show diagnostics as you write. The formatter controls optional checks and can preview changes across the project. [Lint and format Markdown](../notes/editing.md#lint-and-format-markdown)
- Choose **Editor → Configure date and time formats** to set how Lode inserts the local date, time, and timestamp. Clear a field and save to restore its default. [Date and time tokens](../notes/editing.md#edit-text-headings-and-tasks-from-the-palette)
- Under **Editor caret**, choose a bar, block, or underline for the insert caret. **Typing mode → Overwrite** uses a block caret and replaces characters as you type. The **Insert** key toggles modes by default. **Blink caret** requires **Interface animations** to be active.
- **Caret color** applies to the Markdown editor, including Vim mode. Set **Vim caret color** to use a separate color while Vim-style editing is enabled. Reset the Vim color to inherit the editor color, or reset the editor color to follow your theme.
- In **Settings → General → Menus**, choose **Simple** or **Advanced** for the right-click menu. Advanced adds formatting, note search, and link and file actions.

## Links and project files

Open **Settings → Project files** for these controls.

- Under **New notes**, turn on **Add YAML frontmatter** to start new Markdown notes with a `created` field containing the local date. Enter additional field names one per line under **Frontmatter fields**. Their values start blank. A folder default or a template you choose supplies the entire note instead. [Templates and journals](../notes/templates-and-journal.md)
- **Links → New wiki link paths** sets how the link picker and suggestions write new wiki links. Choose **Shortest unique path** or **Full project path**. **Update links after file changes** preserves existing targets when you move a file, rename it, or create a conflicting name. [Wiki links and backlinks](../notes/links.md)
- Under **File tree**, **Automatically create folder notes** adds a blank Markdown note to each new folder by default. **Folder notes** lets you click the folder name to open its matching note and use the arrow or double-click to expand or collapse the folder. [Folder notes](../start/projects.md#folder-notes)
- With a local project open, use **Attachments** to save new files beside the note, in an Attachments subfolder, or in a shared project folder. This section also opens **Attachment inspector**. [Attachments and inspection](../notes/attachments.md)

## Performance and preferences

Under **Performance**, **Interface animations** is **On** by default. Dialogs and menus fade in, tabs blend between colors, and sidebars ease into place. Choose **System** to follow your device’s reduced-motion preference or **Off** to turn these effects off. **Smooth navigation scrolling** is a separate setting and is on by default for navigation in Reading view and sidebars.

On desktop, set **General → PDF viewer** to **Lode** to read PDFs in the app, or **System default** to open them in your usual PDF app.

**Dialog blur** and **Hover previews** are on by default. You can also configure graph rendering and Canvas preview acceleration. Windows has a separate **Hardware acceleration** switch that takes effect after restart. [GPU acceleration](appearance-and-layout.md#gpu-acceleration)

Use **Settings → Backups → Settings backup** to export or import supported preferences as JSON. The same page controls automatic note copies. [Projects and backups](../start/projects.md#back-up-notes-and-preferences-separately) · [File Recovery](../notes/file-recovery.md)

| Settings page | Controls |
| --- | --- |
| [Editor](#editor-and-menus) | Paste, Markdown linting, numbered lists, footnotes, date and time formats, and caret behavior |
| [Project files](#links-and-project-files) | New note defaults, links, folder notes, and attachments |
| [Backups](../notes/file-recovery.md#back-up-a-project-as-dated-zips) | Project ZIP backups and restore, automatic note snapshots, and settings import or export |
| [Appearance and Layout](appearance-and-layout.md) | Themes, CSS snippets, typography, editor panes, toolbars, sidebars, and writing statistics |
| [Keyboard shortcuts](keyboard-shortcuts.md) | Command bindings, contextual keys, tab switching, and Vim-style editing |
| [Lode Sync](sync.md) | Account, project links, and upload controls in supported builds |
| [Official and Community plugins](plugins.md) | Bundled features, installed packages, plugin settings, and project access |
