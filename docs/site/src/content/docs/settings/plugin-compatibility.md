---
title: Plugin API compatibility
description: See which plugin packages and capabilities this Lode release supports.
---

Lode runs plugin packages that declare `"apiVersion": 15`. Catalog entries must match the package manifest and checksum.

| Capability | Requirements |
| --- | --- |
| Commands, notices, paste transforms, basic note access and panels | Available |
| Live Preview table edits (optional `parseGrid` and `replaceGrid`), filters, visible totals, toolbar and cell extensions, custom formula aggregates | Trusted WebView on desktop and mobile; check `api.tables` on older v15 hosts |
| Project storage, form panels, workspace context, metadata and graph, selection edits, conflict-checked note updates | Available |
| Project and note events, side docks, workspace toolbar, editor analysis and completion, fence and embed renderers, attachment reads, note search and batch edits | Available |
| Per-capability grants, background writes, plugin services, custom tabs and menus, interactive rendering, lint fixes and multi-selection transactions | Available |
| Folder and attachment mutations, attachment chunks, project undo, live queries and attachment search | Available |
| Isolated HTML and CSS panels, persistent custom tabs, pane control, note toolbar and status actions, editor shortcuts and marks, Markdown post-processing | Available |
| Project-scoped processes and timers, HTTPS origin grants, dependency checks and service discovery | Available |
| File metadata and lifecycle, replayable filesystem changes, multi-hook attachment transfers, undoable plugin moves and trash operations | Available |
| Trusted desktop DOM and CSS, scripted views, and CodeMirror extension objects | `app:trusted` |
| Supply Vim motions and text objects for fenced code, with optional Markdown heading and section motions | `app:trusted`, `editor:extensions`, and a build exposing `codeMirror.registerCodeNavigation` |
| Nested workspace layouts, dynamic widgets, file viewers, protocol handlers, and Reading, Live Preview, and export hooks | `app:trusted` |
| Trusted desktop and mobile file viewers that index attachment passages and open a search hit at a saved location | `app:trusted` and `attachments:read` |
| External folder mounts, native filesystem events, restart-resumable attachment transfers, and confirmed permanent deletion | `app:trusted` |
| Automatic catalog dependency installation | Declared dependencies and compatible provider packages |
| Settings panels, modal state and close actions, file-tree commands, workspace and index events | Available |
| Registered inline Markdown syntax shared by Source, Live Preview, Reading view, search, and rendered export | `editor:extensions` |
| Extend task cycling separately from checkbox clicks | `editor:extensions`, `editor:write` and a build passing the fourth `registerTaskEdit` callback argument |
| Bases queries and panel-based views, graph queries and local-graph panels | `vault:read` |
| Sandboxed attachment viewers, including mobile | `vault:read` and `attachments:read` |
| Indexed attachment paths for a trusted plugin’s file picker | `app:trusted` and `attachments:read` |
| Custom project trash restore destinations and restart-resumable jobs | the corresponding file grants or `process:run` |
| Revocable saved external folders with read or read-write access, and file stamps for polling folders outside the project | Desktop with `app:trusted` |
| Multiple releases per catalog and coordinated update plans across catalogs | Catalog format 2 for multiple releases |
| Pane and tab management, project and file windows, searchable suggestion dialogs, scoped hotkeys, and file-tree badges and drop targets | Desktop with `app:trusted` |
| Nestable namespaced Markdown blocks with Markdown or literal bodies | `editor:extensions` |
| Custom HTML serializers for owned Markdown blocks in Live Preview, Reading view, note embeds, and rendered document export | `editor:extensions` and `app:trusted` |
| Shared CodeMirror extension objects on Android and iPhone | mobile platform opt-in and `app:trusted` |
| Shared template and command registration, portable defaults, recent note changes | Trusted v15 with `vault:read`. Check for `api.notes.registerLibrary` and `api.notes.recentChanges` independently. |
| Trusted project file scans, bounded reads, document conversion, and conflict-checked note merges on desktop and mobile | `app:trusted` and applicable project grants |
| Trusted link and embed resolution in supplied Markdown on compatible API 15 builds | `app:trusted`, `vault:read` |
| Searchable passages from trusted file viewers and navigation to a matching passage | Compatible desktop or mobile API v15 build, `app:trusted`, and `attachments:read`. Feature-detect `workspace.registerFileViewer` on mobile. The search-only `workspace.registerAttachmentSearch` is desktop-only. |
| Conflict-checked attachment replacement through `projectFiles.replace` | `app:trusted`, `attachments:read`, and `attachments:write` |
| Live Bases layouts with saved view settings in files and embeds, plus custom formula functions | `app:trusted` |
| Graph Explorer node colors and selectable layouts for project and local maps | `app:trusted` and the Visual Workspace official plugin |
| OS-managed one-shot jobs via Windows Task Scheduler | `app:trusted` and `jobs:os` |
| Read-only external folder access on Android and iPhone for the active session | mobile opt-in, `app:trusted`, and `folders:external` |
| Listing and checking file metadata for polling an approved external folder | Compatible desktop API v15 build and a trusted saved mount outside the project; feature-detect `listFiles` and `stat` |
| Project- and release-scoped device credentials on desktop and mobile | `app:trusted` and `secrets:device` |
| Desktop CLI launch hooks and OS `lode://plugin-global/…` links | `app:trusted` and `cli:hook` or `protocol:global` |
| Sandboxed editor snapshots, directed selections, undoable text edits, and cursor or selection changes without a text edit | Commands and panels, with `editor:read` and `editor:write` respectively |
| Dynamic palette commands with availability checks and contextual menu builders | `app:trusted` |
| Custom settings controls with profile setting updates, custom dialogs with JSON results, and searchable pickers on mobile | `app:trusted` |
| Asynchronous editor suggestions with custom triggers and replacement ranges | `app:trusted` |
| Multiple custom view instances, mount and close lifecycles, and pane change subscriptions | `app:trusted`. Pane and window mutations require desktop. |
| Stable pane IDs, tab badges, and opening a file while preserving workspace focus | Tab badges and file opening require desktop with `app:trusted`. Feature-detect `workspace.registerTabBadge` on older API v15 builds. |
| Project link resolution with or without a source note, positions for headings, blocks, links and embeds, and detailed file and note cache events | Sandbox with `vault:read`, including mobile opt-in |
| Structured frontmatter transforms with conflict checking and project undo | Sandbox with `vault:read` and `vault:modify`, plus `vault:background-write` for lifecycle writes |
| Inline Markdown bodies inside namespaced directives | `editor:extensions`, including mobile opt-in |
| Custom HTML serializers for owned inline directives | `editor:extensions` and `app:trusted`, including mobile opt-in |
| Render hooks for Reading view, Live Preview widgets, export, and nested note embeds, with per-mount cleanup | `app:trusted`, including mobile opt-in |
| Observe the project note index, open a note at a verified range, and use the journal from a trusted view | `app:trusted` with the corresponding vault grants |
| Extend user-initiated Markdown checkbox and task status edits in Source, Live Preview, and Reading view | `app:trusted`, `editor:extensions`, and `editor:write` |
| Parse note Markdown, observe the project tag index, and capture one undoable editor transaction | `app:trusted` with the corresponding vault and editor grants |
| Windows, macOS, Linux | Available |
| Android and iPhone | `"platforms": ["desktop", "mobile"]` or `["mobile"]` |

`platforms` defaults to desktop. Both sandboxed and trusted packages can declare mobile support. Mobile runs hooks in the local project while Lode is open. Durable jobs resume after restart when the project opens and the same release has `process:run`. On compact screens, side docks open as dialogs. On compatible mobile builds, only the official Lode AI package can use the AI bridge for chat and replacement review. Saved desktop mounts and window management, Native Project Terminal, desktop package watching, and the desktop local-folder Sync lifecycle require desktop. iOS and Android device verification is separate from the desktop compatibility harness.

The installed app runs plugins. The browser sample runs the core editor. Attachment contents have a separate grant from `vault:read`. A change to the package API or requested access requires a fresh project grant. Select the plugin in **Settings → Community plugins** to review capabilities under **Project access**. Event-driven writes, process execution, HTTPS access, and optional platform capabilities start off. Trusted releases require a separate grant for every checksum. The enable prompt offers **Enable and trust** when the validated package requests trusted app access.

- [Build a plugin](build-a-plugin.md) — starter, author guide, and package checks.
- [Migrate an Obsidian plugin](migrate-obsidian-plugin.md) — host-object adapters, source ports, and remaining compatibility gaps.
