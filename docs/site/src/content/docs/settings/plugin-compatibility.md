---
title: Plugin API compatibility
description: Compare Lode plugin API versions and their desktop and mobile support.
---

The manifest’s `apiVersion` selects the host contract. This guide tracks the current Lode source, which runs v1 through v15 bundles on desktop. Published app builds may support an earlier API. Choose the oldest API that covers your feature and test the package on the app builds you intend to support. The installed plugin’s project access details show its API version and dependency status.

| Capability | Earliest API |
| --- | --- |
| Commands, notices, paste transforms, basic note access and panels | v1 |
| Project storage, form panels, workspace context, metadata and graph, selection edits, conflict-checked note updates | v2 |
| Project and note events, side docks, workspace toolbar, editor analysis and completion, fence and embed renderers, attachment reads, note search and batch edits | v3 |
| Per-capability grants, background writes, plugin services, custom tabs and menus, interactive rendering, lint fixes and multi-selection transactions | v4 |
| Folder and attachment mutations, attachment chunks, vault undo, live queries and attachment search | v4 |
| Isolated HTML and CSS panels, persistent custom tabs, pane control, note toolbar and status actions, editor shortcuts and marks, Markdown post-processing | v5 |
| Project-scoped processes and timers, HTTPS origin grants, dependency checks and service discovery | v5 |
| File metadata and lifecycle, replayable filesystem changes, multi-hook attachment transfers, undoable plugin moves and trash operations | v5 |
| Trusted desktop DOM and CSS, scripted views, and CodeMirror extension objects | v6 with `app:trusted` |
| Nested workspace layouts, dynamic widgets, file viewers, protocol handlers, and Reading, Live Preview, and export hooks | v6 with `app:trusted` |
| External folder mounts, native filesystem events, restart-resumable attachment transfers, and confirmed permanent deletion | v6 with `app:trusted` |
| Automatic catalog dependency installation | v6 host, using v5 or later dependency declarations |
| Settings panels, modal state and close actions, file-tree commands, workspace and index events | v7 |
| Registered inline Markdown syntax shared by Source, Live Preview, Reading view, search, and rendered export | v7 with `editor:extensions` |
| Bases queries and panel-based views, graph queries and local-graph panels | v7 with `vault:read` |
| Sandboxed attachment viewers, including mobile | v7 with `vault:read` and `attachments:read` |
| Custom project trash restore destinations and restart-resumable jobs | v7 with the corresponding file grants or `process:run` |
| Revocable saved external folders with read or read-write access | v7 desktop with `app:trusted` |
| Multiple releases per catalog and coordinated update plans across catalogs | v7 host, catalog format 2 for multiple releases |
| Pane and tab management, project and file windows, searchable suggestion dialogs, scoped hotkeys, and file-tree badges and drop targets | v8 desktop with `app:trusted` |
| Nestable namespaced Markdown blocks with Markdown or literal bodies | v9 with `editor:extensions` |
| Custom HTML serializers for owned Markdown blocks in Live Preview, Reading view, note embeds, and rendered document export | v9 with `editor:extensions` and `app:trusted` |
| Shared CodeMirror extension objects on Android and iPhone | v9 with mobile platform opt-in and `app:trusted` |
| Live Bases layouts with saved view settings in files and embeds, plus custom formula functions | v10 with `app:trusted` |
| Graph Explorer node colors and selectable layouts for vault and local maps | v10 with `app:trusted` and Visual Workspace |
| OS-managed one-shot jobs via Windows Task Scheduler | v11 with `app:trusted` and `jobs:os` |
| Read-only external folder access on Android and iPhone for the active session | v11 with mobile opt-in, `app:trusted`, and `folders:external` |
| Project- and release-scoped device credentials on desktop and mobile | v11 with `app:trusted` and `secrets:device` |
| Desktop CLI launch hooks and OS `lode://plugin-global/…` links | v11 with `app:trusted` and `cli:hook` or `protocol:global` |
| Sandboxed editor snapshots with directed selections and undoable text and selection transactions | v12 in commands and panels, with `editor:read` and `editor:write` respectively |
| Dynamic palette commands with availability checks and contextual menu builders | v13 with `app:trusted` |
| Custom settings controls with profile setting updates, custom dialogs with JSON results, and searchable pickers on mobile | v13 with `app:trusted` |
| Asynchronous editor suggestions with custom triggers and replacement ranges | v13 with `app:trusted` |
| Multiple custom view instances, mount and close lifecycles, and pane change subscriptions | v13 with `app:trusted`. Pane and window mutations from v8 require desktop. |
| Project link resolution, positions for headings, blocks, links and embeds, and detailed file and note cache events | v14 sandbox with `vault:read`, including mobile opt-in |
| Structured frontmatter transforms with conflict checking and vault undo | v14 sandbox with `vault:read` and `vault:modify`, plus `vault:background-write` for lifecycle writes |
| Inline Markdown bodies inside namespaced directives | v15 with `editor:extensions`, including mobile opt-in |
| Custom HTML serializers for owned inline directives | v15 with `editor:extensions` and `app:trusted`, including mobile opt-in |
| Render hooks for Reading view, Live Preview widgets, export, and nested note embeds, with per-mount cleanup | v15 with `app:trusted`, including mobile opt-in |
| Windows, macOS, Linux | v1 |
| Android and iPhone | v4 with `"platforms": ["desktop", "mobile"]` or `["mobile"]` |

`platforms` defaults to desktop. Sandboxed packages from v4 and trusted packages from v9 can declare mobile support. Mobile runs hooks in the local project while Lode is open. Durable jobs resume after restart when the project opens and the same release has `process:run`. On compact screens, side docks open as dialogs. Saved desktop mounts and window management, Native Project Terminal, the Lode AI bridge, desktop package watching, and the desktop local-folder Sync lifecycle require desktop. iOS and Android device verification is separate from the desktop compatibility harness.

The installed app runs plugins. The browser sample runs the core editor. Starting with v4, attachment contents have a separate grant from `vault:read`. A change to the package API or requested access requires a fresh project grant. Use **Settings → Community plugins → Installed → Project access** to review capabilities. Event-driven writes, process execution, HTTPS access, trusted app access, and all five v11 capabilities start off. Trusted releases require a separate grant for every checksum.

- [Build a plugin](build-a-plugin.md) — starter, author guide, and package checks.
- [Migrate an Obsidian plugin](migrate-obsidian-plugin.md) — host-object adapters, source ports, and remaining compatibility gaps.
