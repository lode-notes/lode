---
title: Build a plugin
description: Build, test, and install a Lode community plugin from the TypeScript starter.
---

Community plugins run in the installed Lode app. Sandboxed packages from v4 and trusted packages from v9 can opt into Android and iPhone support. You can install a package from a file without publishing it.

## Pick what your plugin does

| If you want to… | Use |
| --- | --- |
| Run an action from the command palette or a note’s context menu, such as formatting a selection | A **command** |
| Show an interactive view with buttons, lists, text fields, checkboxes, or select menus | A **panel** |
| Clean up Markdown when you use smart paste | A **paste transform** |
| Respond to opening a project or note, saving, renaming, or trashing a note | A **lifecycle hook** (v3) |
| Keep a dashboard next to the editor or add a toolbar button | A **docked panel** or **toolbar action** (v3) |
| Suggest completions, mark problems, decorate text, or render a custom fence or embed | An **editor hook** or **renderer** (v3) |
| Add tabs, context-menu actions, interactive render buttons, or quick fixes | **Workspace and editor contributions** (v4) |
| React to file, metadata, link, Sync, or query changes | An **event hook** (v4) |
| Move files, write or stream attachments, subscribe to search, or call another plugin | **Vault, search, and service APIs** (v4) |
| Add a persistent HTML/CSS tab, rearrange note panes, or contribute note toolbar or status actions | **Workspace and view extensions** (v5) |
| Add CodeMirror shortcuts or literal marks, or transform Reading view HTML | **Editor contributions and Markdown post-processing** (v5) |
| Keep state between hooks, schedule work, or request an HTTPS endpoint | **Processes, timers, and network grants** (v5) |
| Replay file changes, write attachments across hooks, or negotiate a service dependency | **File journal, transfers, and dependencies** (v5) |
| Render live Bases results, add formula functions, or customize Graph Explorer | **Trusted Bases and graph hooks** (v10) |
| Schedule a Windows job, read an external mobile folder, store a credential, or handle a desktop launch request | **Trusted platform capabilities** (v11) |
| Resolve a note link, locate Markdown syntax, react to file and cache changes, or transform nested frontmatter | **Vault and metadata APIs** (v14) |
| Render Markdown inside an inline directive, customize its HTML, or mount interactive content in nested note embeds | **Markdown extensions** (v15) |

## Start with a working example

1. Copy the [TypeScript plugin starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin) to its own folder. Install Node.js 22.13 or later, then run `npm ci` and `npm test` in that folder. The example builds into `dist/`.
2. Edit `manifest.json` to name the plugin and declare its capabilities. Edit `src/index.ts` to implement them. Use `sdk/index.d.ts` as the API reference, and update `tests/plugin.test.mjs` for the behavior you want to support.
3. Run `npm run check` and `npm test`. In a disposable desktop project, open **Settings → Community plugins → Install from file**, pick `dist/*.lode-plugin`, and enable it for that project. Try the new action and make sure it behaves as expected.

## Use the Plugin API

The starter example uses `apiVersion: 2`. Choose the oldest API that covers your feature. Choose v7 for shared Markdown syntax, host-native panels, Bases and graph queries, and durable jobs. Trusted WebView extensions declare `app:trusted` and export `activate` from `src/webview.ts`. See the [compatibility matrix](plugin-compatibility.md) or the [Obsidian migration guide](migrate-obsidian-plugin.md).

- **Workspace and notes:** With `vault:read`, find the focused or clicked note, inspect open tabs, search notes, read tags and properties, or find notes connected by links.
- **Note changes:** Use `vault:write` to create new notes and `vault:modify` to update existing notes with a check for conflicting changes.
- **Structured vault access (v3):** Search by tag or property, page through results with matching passages, read attachments, and update properties or edit multiple notes with one vault undo.
- **Editor:** Use `editor:read` to read a Markdown selection and `editor:write` to replace it or insert text at the cursor. Changes can be undone in the editor.
- **Project storage:** Use `storage:project` to remember data such as a panel’s last query on this device.
- **Vault and search (v4):** Use separate attachment grants to read or write chunks, move attachments, and search indexed PDF, image OCR, or transcript passages. Use `folders:write` for folder changes. Subscribe to search changes or undo and redo recorded vault changes.
- **Automation (v4):** Event hooks can observe changes with read grants. File mutations require the user to separately enable `vault:background-write` as well as granting permission for the underlying operation.

### API versions

- **Plugin API v15** adds inline directives with Markdown bodies, trusted inline serializers, and trusted render hooks with cleanup in Reading view, Live Preview, document export, and nested note embeds. See the [v15 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v15).
- **Plugin API v14** adds sandboxed link resolution, metadata ranges, file and note cache events, and conflict-checked frontmatter transformations. See the [v14 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v14).
- **Plugin API v13** lets trusted plugins register context-aware commands and menus, mount interactive settings and dialogs, and supply editor suggestions with custom triggers. Custom tabs retain instance state across tab switches and pane moves. The hooks support desktop and mobile opt-in. See the [v13 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v13).
- **Plugin API v12** gives sandboxed commands and panels an editor snapshot with full Markdown and directed selections. Submit text and result selections together for one undoable edit. See the [v12 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v12).
- **Plugin API v11** adds Windows Task Scheduler jobs, read-only external folders on mobile, device credential storage, and desktop CLI and system-link hooks. Each requires its own project grant. See the [v11 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v11).
- **Plugin API v10** adds live Bases views with saved settings, formula functions for filters, columns, and summaries, and node color and layout hooks for Graph Explorer. The trusted hooks support desktop and mobile opt-in. See the [v10 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v10).
- **Plugin API v9** adds nestable Markdown block grammars, custom block HTML serializers, and trusted CodeMirror extensions on mobile. See the [v9 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v9).
- **Plugin API v8** adds pane and window controls, searchable suggestions, scoped hotkeys, and file-tree badges and drop targets for trusted desktop plugins. See the [v8 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v8).
- **Plugin API v7** adds settings pages, mobile attachment viewers, shared inline syntax, Bases and graph contributions, and reusable porting adapters. See the [v7 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v7).
- **Plugin API v6** adds trusted desktop contributions for custom views, CodeMirror, layouts, widgets, Markdown rendering, and native file workflows. Each trusted release needs explicit project approval. See the [v6 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v6).
- **Plugin API v5** adds persistent panels, automation, and network grants. Ask users to enable process or network access in the project if the feature needs it. See the [v5 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v5).

Request only the permissions used by the plugin. Paste transforms receive the Markdown being pasted, its source type, and plugin settings. See the [development guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md) for API limits and working examples.

Run `npm run watch` from the starter and use **Settings → Community plugins → Installed → Watch local package…** to try rebuilds in a disposable project. The **Installed** page also shows plugin logs and project access diagnostics. The development guide includes a compatibility harness that runs your bundle in Lode’s QuickJS runtime with mock host replies. For reusable adapters and real source ports, see the [Obsidian migration guide](migrate-obsidian-plugin.md#run-two-community-plugin-ports).

## Share it when it’s ready

Keep your plugin in its own repository. Follow the [starter’s release instructions](https://github.com/lode-notes/lode/tree/main/templates/github-plugin#publish-a-plugin) to attach the package to a GitHub release, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) if you want it to appear in the community store. To report an issue with the plugin API, use [Lode’s GitHub Issues](https://github.com/lode-notes/lode/issues).
