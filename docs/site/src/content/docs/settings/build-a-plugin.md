---
title: Build a plugin
description: Build, test, and install a Lode community plugin from the TypeScript starter.
---

Community plugins run in the installed Lode app. Plugins can opt into Android and iPhone support by declaring `mobile` in `platforms` after testing those platforms. You can install a package from a file without publishing it.

## Pick what your plugin does

| If you want to… | Use |
| --- | --- |
| Run an action from the command palette or a note’s context menu, such as formatting a selection | A **command** |
| Show an interactive view with buttons, lists, text fields, checkboxes, or select menus | A **panel** |
| Clean up Markdown when you use smart paste | A **paste transform** |
| Respond to opening a project or note, saving, renaming, or trashing a note | A **lifecycle hook** |
| Keep a dashboard next to the editor or add a toolbar button | A **docked panel** or **toolbar action** |
| Suggest completions, mark problems, decorate text, or render a custom fence or embed | An **editor hook** or **renderer** |
| Add tabs, context-menu actions, interactive render buttons, or quick fixes | **Workspace and editor contributions** |
| React to file, metadata, link, Sync, or query changes | An **event hook** |
| Move files, write or stream attachments, subscribe to search, or call another plugin | **Project, search, and service APIs** |
| Add a persistent HTML/CSS tab, rearrange note panes, or contribute note toolbar or status actions | **Workspace and view extensions** |
| Add CodeMirror shortcuts or literal marks, or transform Reading view HTML | **Editor contributions and Markdown post-processing** |
| Keep state between hooks, schedule work, or request an HTTPS endpoint | **Processes, timers, and network grants** |
| Replay file changes, write attachments across hooks, or negotiate a service dependency | **File journal, transfers, and dependencies** |
| Render live Bases results, add formula functions, or customize Graph Explorer | **Trusted Bases and graph hooks** |
| Schedule a Windows job, read an external mobile folder, store a credential, or handle a desktop launch request | **Trusted platform capabilities** |
| Resolve a note link, locate Markdown syntax, react to file and cache changes, or transform nested frontmatter | **Project and metadata APIs** |
| Render Markdown inside an inline directive, customize its HTML, or mount interactive content in nested note embeds | **Markdown extensions** |

## Start with a working example

1. Copy the [TypeScript plugin starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin) to its own folder. Install Node.js 22.13 or later, then run `npm ci` and `npm test` in that folder. The example builds into `dist/`.
2. Edit `manifest.json` to name the plugin and declare its capabilities. Edit `src/index.ts` to implement them. Use `sdk/index.d.ts` as the API reference, and update `tests/plugin.test.mjs` for the behavior you want to support.
3. Run `npm run check` and `npm test`. In a disposable desktop project, open **Settings → Community plugins → Install from file**, pick `dist/*.lode-plugin`, and enable it for that project. Try the new action and make sure it behaves as expected.

## Use the Plugin API

Use `apiVersion: 15`, `CommunityPluginManifestV15`, and `CommunityPluginModuleV15`. Match the manifest’s declared hooks in the default export of `src/index.ts`. Trusted WebView extensions declare `app:trusted` and export `activate(api: TrustedPluginContextV15)` from `src/webview.ts`. See the [development guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md).

- **Workspace and notes:** With `vault:read`, find the focused or clicked note, inspect open tabs, search notes, read tags and properties, or find notes connected by links.
- **Note changes:** Use `vault:write` to create new notes and `vault:modify` to update existing notes with a check for conflicting changes.
- **Structured project access:** Search by tag or property, page through results with matching passages, read attachments, and update properties or edit multiple notes in one undoable change.
- **Editor:** Use `editor:read` to read a Markdown selection and `editor:write` to replace it or insert text at the cursor. Changes can be undone in the editor.
- **Project storage:** Use `storage:project` to remember data such as a panel’s last query on this device.
- **Project files and search:** Use separate attachment grants to read or write chunks, move attachments, and search indexed PDF, image OCR, or transcript passages. Use `folders:write` for folder changes. Subscribe to search changes or undo and redo recorded project changes.
- **Automation:** Event hooks can observe changes with read grants. File mutations require the user to separately enable `vault:background-write` as well as granting permission for the underlying operation.

Request only the permissions used by the plugin. Paste transforms receive the Markdown being pasted, its source type, and plugin settings. See the [development guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md) for API limits and working examples.

Run `npm run watch` from the starter and use **Watch local package…** in **Settings → Community plugins** to try rebuilds in a disposable project. Select the plugin to see its project access diagnostics, and expand **Plugin logs** below the list for session messages. The development guide includes a compatibility harness that runs your bundle in Lode’s QuickJS runtime with mock host replies. For reusable adapters and real source ports, see the [Obsidian migration guide](migrate-obsidian-plugin.md#run-two-community-plugin-ports).

## Localize your plugin

Wrap all plugin-authored UI text in the plugin's `t(...)`, including menus, buttons, tooltips, accessibility labels, notices, and errors. Use a complete English message as the key, such as `t('Open {note}', { note })`, with named placeholders for dynamic values.

Add translations under your plugin's `src/locales/<locale>.json`, one JSON file per language, and bundle the files with the plugin. For example, `src/locales/es.json` can contain `{ "Open {note}": "Abrir {note}" }`. Every plugin ships its own dictionaries, even in a repository with multiple plugins. Lode's app UI uses separate dictionaries under `src/lib/locales/`. Missing translations display the English message. See the [starter localization example](https://github.com/lode-notes/lode/tree/main/templates/github-plugin#localize-your-plugin-interface).

## Share it when it's ready

Keep your plugin in its own repository. Set the first release version in `manifest.json` and increment it for each update. The [starter’s release workflow](https://github.com/lode-notes/lode/tree/main/templates/github-plugin#publish-a-plugin) builds and publishes the package when you push a matching version tag, or when you merge a release version to `main` with the repository Actions variable `LODE_AUTO_RELEASE` set to `true`.

[Submit the release’s catalog entry](https://github.com/lode-notes/community-plugins#submit-a-plugin) to have a first release or update reviewed for the community catalog. To report a Plugin API issue, use [Lode’s GitHub Issues](https://github.com/lode-notes/lode/issues).
