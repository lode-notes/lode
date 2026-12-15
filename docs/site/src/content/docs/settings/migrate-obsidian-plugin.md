---
title: Migrate an Obsidian plugin
description: Port an Obsidian plugin to Lode’s sandboxed and trusted APIs on desktop and mobile.
---

Start with the [Lode starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin), the [compatibility matrix](plugin-compatibility.md), and the [published Obsidian TypeScript API](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts). Reuse pure TypeScript and Markdown transformations. Adapt host calls to Lode’s per-invocation context. Port direct DOM and CodeMirror integrations to the trusted WebView entry point. Use v9 for mobile editor integrations.

| Obsidian integration | Lode integration |
| --- | --- |
| `Plugin.onload`, `onunload`, `registerEvent`, `registerInterval` | Use declared lifecycle hooks, `project-open`, and best-effort `project-close`. With `process:run`, keep module state and use declared timers through `process.schedule`. |
| `addCommand`, `checkCallback`, `file-menu`, `editor-menu` | Use v13 `commands.register` with an `available` callback and `menus.register` to build actions for the clicked target. Use manifest commands and menus for static contributions in the sandbox. |
| `addRibbonIcon`, `addStatusBarItem` | Use declared `toolbar` targets or trusted desktop `workspace.registerWidget` for dynamic controls. |
| `ItemView`, `FileView` | Use v13 `workspace.registerViewType` and `createView` for separate tab instances. Move setup and teardown into `create`, `mount`, and `onClose`. Use `onChange` for state and pane changes. Sandboxed attachment viewers can use v7 `fileViews`. |
| `Modal`, `PluginSettingTab` | Use v13 `dialogs.open` for custom controls and a JSON result, and `settingsPages.register` for a custom page backed by declared profile settings. Sandboxed hooks can open a declared form with `workspace.openModal` and return `close: true`. |
| `WorkspaceLeaf`, `WorkspaceWindow` | Use v13 `workspace.getPanes` and `onPaneChange` for snapshots and subscriptions. Use the v8 desktop pane and window methods to split, focus, close, move tabs, or open a native window. Sandboxed hooks can read `workspace.layout()` and call `workspace.apply()`. |
| `SuggestModal`, `FuzzySuggestModal`, `EditorSuggest` | Pass labeled choices to `dialogs.suggest()` (v8 desktop, v13 mobile). For suggestions inside editable Markdown, use v13 `editor.registerSuggestions` and return a replacement range and choices. |
| `Scope.register` | Register v8 hotkeys scoped to the editor, Reading view, file tree, workspace, or one of your scripted views. |
| File explorer badges and drop handlers | Register v8 badges and drop targets by project-relative row path. Return cleanup from your integration or use the disposable registration handle. |
| `MarkdownView.editor`, `Editor.transaction` | Use v12 `portEditor(editor)` for line and column positions, directed selections, and one undoable edit. The native v12 API uses UTF-16 offsets in LF-normalized text. V4 offers selection-only reads and text transactions. |
| `registerEditorExtension` | Register CodeMirror `Extension` objects with `api.codeMirror.register` in v6 on desktop or v9 with mobile opt-in. Use the starter’s shared CodeMirror imports. Sandboxed plugins can use shortcuts, marks, analysis, completions, and lint fixes. |
| `registerMarkdownCodeBlockProcessor`, `registerMarkdownPostProcessor`, `MarkdownRenderChild` | Use namespaced fence and embed renderers for portable output. In trusted v15 plugins, use `api.markdown.registerRenderHook` to process rendered DOM, including existing language-tagged code fences. Each nested note embed gets its own origin, fragment, abort signal, and cleanup callback. |
| Custom inline and block syntax | Declare v15 `markdownSyntax` with `body: "markdown"` to parse inline Markdown inside a directive, and v9 `markdownBlocks` for nestable blocks. Use `api.markdown.registerInlineSerializer` or `api.markdown.registerSerializer` to customize the corresponding HTML. |
| `Vault` / `FileManager` / `FileSystemAdapter` | Use `portVault(context)` for file lookups, paged folder listings, and conflict-checked text transforms. Use `portApp(context).fileManager` to rename or trash files. Trusted desktop plugins can watch files, request saved external folder access through `files.mounts`, and resume attachment writes with `transfers.list`. Use `files.changes` for replay and `files.restoreTo` for an unused path in an existing project folder. |
| `FileManager.processFrontMatter` | Await `portApp(context).fileManager.processFrontMatter(file, callback)` in v14 commands and panels. The callback can change or delete keys in a nested JSON-compatible mapping. Use `portFrontmatter(context.notes)` in lifecycle hooks with the background-write grant. |
| `Vault.on` for create, modify, rename, and delete | Declare the v14 `vault-change` hook. Each record includes an operation, kind, path, origin, and journal cursor. Lode moves also include the prior path. Disk changes arrive through periodic scans. Use `files.changes(cursor)` for replay. |
| `Plugin.loadData` and `Plugin.saveData` | Use `portData(context.storage)` for JSON data scoped to the open Lode project with `storage:project`. |
| `registerObsidianProtocolHandler` | Declare `protocolHandlers` and `protocol:global` for trusted desktop v11. Register `api.protocol.register` and update system links to `lode://plugin-global/<plugin-id>/<action>`. The user confirms delivery in the open approved project. |
| `registerCliHandler` | Declare `cliHooks` and `cli:hook` for trusted desktop v11. Use `api.cli.register` and invoke `lode --plugin-hook <plugin-id> <action> -- [args]`. The running app handles the request after confirmation. |
| `SecretStorage` | Use trusted v11 `api.secrets` with `secrets:device`. Lode stores secrets on the device and scopes them to a project and exact release. |
| External folders and OS scheduling | Request a session folder handle with v11 `api.externalFolders` on Android or iPhone. Use `api.backgroundJobs` for one-shot Windows jobs and v7 `jobs` for restart-resumable project jobs. |
| `requestUrl` | Declare HTTPS origins and request `network:request`. Use `network.request` for bounded text or JSON requests. |
| `MetadataCache`, backlinks, Dataview-style refresh | In v14, await `metadataCache.getFirstLinkpathDest(linkpath, sourcePath)` for wiki destinations, or `notes.resolveLink(sourcePath, target, false)` for Markdown destinations. `getFileCache(file)` includes UTF-16 ranges for headings, blocks, links, and embeds. Use `note-cache-change` to refresh after edits and `vault-change` to invalidate changed paths. Use `index-ready` when relying on indexed aliases or backlinks. |
| `registerBasesView` | Use trusted v10 `api.bases.registerView` for live rows and settings in files and embeds. Subscribe to evaluated snapshots and use `publisher.plugin:id` as the saved view type. Sandboxed v7 panels declare `baseViews` and fetch a page through `bases.query`. |
| Custom Bases calculations | Register a synchronous v10 function with `api.bases.registerFormula`. Call it as `plugin["publisher.plugin/id"](...)` in filter, formula, or summary expressions. |
| Graph styling and layout | Port node coloring and positioning to trusted v10 `api.graph.registerNodeColor` and `api.graph.registerLayout`. Layouts receive the visible nodes and links in Graph Explorer. |
| Plugin dependencies and cross-plugin calls | Declare versioned dependencies. Catalog installs resolve compatible providers across participating sources. Project approval remains per plugin. Discover active providers with `plugins.resolve` and call their declared services with JSON through `plugins.call`. |

For example, port an editor-menu action that uppercases selected text:

```ts
import type { CommunityPluginModuleV4 } from '../sdk/index';

export default {
  commands: {
    async uppercase({ editor }) {
      const selection = await editor.selections();
      const changes = selection?.ranges
        .filter(({ from, to }) => from !== to)
        .map(({ from, to, text }) => ({ from, to, insert: text.toUpperCase() }));
      if (changes?.length) await editor.transact(changes);
    },
  },
} satisfies CommunityPluginModuleV4;
```

Set `apiVersion` to `4`, permissions to `["editor:read", "editor:write"]`, and declare command `{ "id": "uppercase", "title": "Uppercase selection" }` and menu `{ "command": "uppercase", "surface": "editor" }` in their respective arrays. Run `npm run check` and `npm test`; install the resulting package in a disposable project and try multiple selections, a denied capability, and undo. If you declare mobile support, test the same workflow with touch and a hardware keyboard.

## Adapt Node, Electron, and Obsidian host objects

Import the [typed adapters](https://github.com/lode-notes/lode/blob/main/packages/plugin-sdk/porting.ts) from `@lode/plugin-sdk/porting` or from `sdk/porting.ts` in the starter. Create an adapter inside each hook so it uses that invocation’s project and grants. File values expose `path`, `kind`, `name`, `basename`, `extension`, and the parent path. Use `kind` where source code checks `instanceof TFile` or `TFolder`. Obsidian imports and bundles require source changes.

- `vault.process(file, transform)` awaits a Markdown read, applies a synchronous transform once, and writes only if the text changes. It rejects if the note changed in the meantime. Use `vault:read` and `vault:modify`, plus `vault:background-write` for lifecycle writes. `vault.modify(file, expected, next)` accepts the previously read text explicitly.
- `fileManager.processFrontMatter(file, callback)` applies a structured edit with the same grants and records it in vault history. The callback receives a mutable mapping and can return a promise. Read the original Markdown through `notes.read` for range-based work and normalize its BOM and line endings before using `getFileCache(file).positions`. [v14 author guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#plugin-api-v14)
- `workspace.getActiveFile()` and `workspace.getTargetFile()` distinguish the focused note from a file menu target. `workspace.getLeaf(pane?)` exposes an existing pane, with `openFile(file)` and `focus()` behind `workspace:layout`. Use the `workspace-change` hook for notifications.
- `portEditor(context.editor)` returns `null` when the hook has no editor. Its reads use one snapshot. Await `editor.transaction({ changes, selections, mainIndex })` to commit. Changes use the original positions and selections use the position in the resulting text. A changed editor or selection causes the write to reject.

- For `node:fs/promises` and `node:path`, use `projectMarkdown(context)` and `projectPath` for visible project-relative Markdown files. Use the SDK attachment interfaces for binary data. Handle conflicts and grants as ordinary operation failures.
- For Electron dialogs and file viewers, declare panels. Use the host to open a modal, submit fields, and close on completion. Port a clipboard write in a trusted desktop view to `copyText(text)` inside the view's click handler. Use declared network origins for requests.
- Obsidian’s own mobile runtime also excludes Node and Electron APIs. Port native modules, arbitrary subprocesses, and Electron IPC integrations to a platform-specific design. [Obsidian mobile development](https://docs.obsidian.md/Plugins/Getting%20started/Mobile%20development)

## Run two community plugin ports

The starter includes MIT-licensed source ports with pinned upstream revisions and a manifest for each. Run `npm ci --prefix templates/github-plugin` and `npm run check:plugin:ports` from the Lode checkout. The check builds both `.lode-plugin` packages with the starter and runs them in the desktop QuickJS runtime with scripted host replies and permission checks.

| Source port | What the check covers |
| --- | --- |
| [Title Sync](https://github.com/sapegin/obsidian-title-sync/tree/0d143b071d8efc9ed99aa55af9d9ff2eb38f671e) | The v7 `note-rename` event updates a matching H1, adds a missing H1 after frontmatter, and preserves a custom heading. It exercises conflicts and a denied background write. |
| [Case Formatter](https://github.com/dariocast/obsidian-case-formatter/tree/c94302abfdf3e9477f3c97120b00139080f57392) | Four case conversions through v12 commands, Unicode length changes, multiple and backward selections, a preserved primary selection, missing editor, denied grants, and stale edits. |

Use the installed app to check actual undo, editor menus, project grants, and file renames. Use Android and iPhone devices to verify mobile behavior. See the [source ports and install steps](https://github.com/lode-notes/lode/tree/main/templates/github-plugin/src/examples/ports).

## Remaining integration gaps

| Area | Work remaining |
| --- | --- |
| Editor and Markdown | Dynamic command availability (such as `editorCheckCallback`), editor suggestions with custom UI, selection-only transactions, larger editor snapshots, and arbitrary Markdown syntax trees. |
| Workspace and UI | General `ItemView` and `WorkspaceLeaf` lifecycles, dynamic menus and ribbon controls, richer settings and modal widgets, per-dialog key scopes, native windows for scripted views, and mobile UI equivalents where practical. |
| Platform services | Native watches on saved mounts, persistent or writeable mobile external folders, OS scheduling outside Windows, and plugin-owned URL schemes. |
| Compatibility and ecosystem | Grow the suite with rendering, indexing, custom views, and larger plugin ports. Add installed-app and device fixtures, versioned deprecation guidance, and a reviewable dependency-update preview. |

The comparison uses Obsidian’s published interfaces, including `WorkspaceWindow`, `SuggestModal`, `Scope`, `BasesView`, `SecretStorage`, and `registerCliHandler`. [Obsidian TypeScript declarations](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts)
