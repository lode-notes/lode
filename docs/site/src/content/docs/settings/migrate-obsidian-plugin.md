---
title: Migrate an Obsidian plugin
description: Port an Obsidian plugin to Lode’s sandboxed and trusted APIs on desktop and mobile.
---

Start with the [Lode starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin) and set `"apiVersion": 15` in `manifest.json`. Existing Obsidian bundles cannot be installed directly; build a `.lode-plugin` from the source.

1. Pick one command, event, or view and list the Obsidian APIs it calls. Reuse pure TypeScript and Markdown transformations. Use the [compatibility matrix](plugin-compatibility.md) to map host calls to Lode.
2. Declare the hook and its permissions in `manifest.json`. In `src/index.ts`, use the invocation context and the starter’s `sdk/porting.ts` helpers. Await host calls, including writes that were synchronous in Obsidian.
3. For direct DOM or CodeMirror integrations, use `src/webview.ts` and request `app:trusted`. Build and install in a disposable Lode project before adding more hooks. Opt into `mobile` after checking the platforms you intend to support.

| Obsidian integration | Lode integration |
| --- | --- |
| `Plugin.onload`, `onunload`, `registerEvent`, `registerInterval` | Use declared lifecycle hooks, `project-open`, and best-effort `project-close`. With `process:run`, keep module state and use declared timers through `process.schedule`. |
| `addCommand`, `checkCallback`, `file-menu`, `editor-menu` | Use `commands.register` with an `available` callback and `menus.register` to build actions for the clicked target. Use manifest commands and menus for static contributions in the sandbox. |
| Interactive editor edits | Trusted views can capture the current pane with `api.editor.capture` and apply a conflict-checked transaction later. Use `api.markdown.parse` for Lode’s Markdown syntax and `api.notes.watchTags` for the project tag index. |
| Shared templates and activity summaries | Feature-detect `api.notes.registerLibrary` for project defaults and template commands and `api.notes.recentChanges` for the retained note journal. Both require trusted access and `vault:read`. |
| Vault-backed task views | Trusted views can subscribe with `api.notes?.watchIndex`, open source ranges with `api.notes.openAt`, and extend user-initiated checkbox edits with `api.markdown.registerTaskEdit`. Its optional fourth callback argument identifies a keyboard or palette cycle. |
| `addRibbonIcon`, `addStatusBarItem` | Use declared `toolbar` targets or trusted desktop `workspace.registerWidget` for dynamic controls. |
| `ItemView`, `FileView` | Use `workspace.registerViewType` and `createView` for separate tab instances. Move setup and teardown into `create`, `mount`, and `onClose`. Use `onChange` for state and pane changes. Sandboxed attachment viewers can use `fileViews`. Trusted file viewers can provide passages to Project Search through `workspace.registerFileViewer` (feature-detect on mobile). To handle search hits while leaving regular file opens to another viewer, feature-detect `workspace.registerAttachmentSearch`. |
| `Modal`, `PluginSettingTab` | Use `dialogs.open` for custom controls and a JSON result, and `settingsPages.register` for a custom page backed by declared profile settings. Sandboxed hooks can open a declared form with `workspace.openModal` and return `close: true`. |
| `WorkspaceLeaf`, `WorkspaceWindow` | Use `workspace.getPanes` and `onPaneChange` for snapshots and subscriptions. Use `paneIds` when tracking a pane across layout changes. Desktop pane and window methods can split, focus, close, and move tabs or open a native window. Trusted desktop plugins can decorate tabs with `workspace.registerTabBadge` and open a file with `{ preserveFocus: true }`. Sandboxed hooks can read `workspace.layout()` and call `workspace.apply()`. |
| `SuggestModal`, `FuzzySuggestModal`, `EditorSuggest` | Pass labeled choices to `dialogs.suggest()` on desktop or mobile. For suggestions inside editable Markdown, use `editor.registerSuggestions` and return a replacement range and choices. |
| `Scope.register` | Register hotkeys scoped to the editor, Reading view, file tree, workspace, or one of your scripted views. |
| File explorer badges and drop handlers | Register badges and drop targets by project-relative row path. Return cleanup from your integration or use the disposable registration handle. |
| `MarkdownView.editor`, `Editor.transaction` | Await `portEditor(context.editor)` for familiar line and column reads (`getCursor`, `getRange`) and writes (`setCursor`, `setSelection`, `replaceSelection`, `replaceRange`, `setValue`, `transaction`). Batch text edits and resulting selections in one undoable edit, or update selections on their own. The host uses UTF-16 offsets in LF-normalized text. |
| `registerEditorExtension` | Register CodeMirror `Extension` objects with `api.codeMirror.register` on desktop or with mobile opt-in. Use the starter’s shared CodeMirror imports. Sandboxed plugins can use shortcuts, marks, analysis, completions, and lint fixes. |
| Vim motions in fenced code | On compatible builds, use trusted `api.codeMirror.registerCodeNavigation` with `editor:extensions` to resolve jumps and text objects within the fence body. `api.codeMirror.codeFences` gives editor extensions the same Markdown-aware fence ranges. |
| `registerMarkdownCodeBlockProcessor`, `registerMarkdownPostProcessor`, `MarkdownRenderChild` | Use namespaced fence and embed renderers for portable output. In trusted plugins, use `api.markdown.registerRenderHook` to process rendered DOM, including existing language-tagged code fences. Each nested note embed gets its own origin, fragment, abort signal, and cleanup callback. |
| Custom inline and block syntax | Declare `markdownSyntax` with `body: "markdown"` to parse inline Markdown inside a directive, and `markdownBlocks` for nestable blocks. Use `api.markdown.registerInlineSerializer` or `api.markdown.registerSerializer` to customize the corresponding HTML. |
| `Vault` / `FileManager` / `FileSystemAdapter` | Use `portVault(context)` for file lookups, paged folder listings, and conflict-checked text transforms. Use `portApp(context).fileManager` to rename or trash files. Trusted desktop plugins can watch files, request saved external folder access through `files.mounts`, and resume attachment writes with `transfers.list`. Use `files.changes` for replay and `files.restoreTo` for an unused path in an existing project folder. |
| Project folder imports | Trusted plugins can list and read settled file versions through `api.projectFiles` on desktop and mobile. Use `api.notes.merge` to transform the latest stored note or create one, and `api.conversion` for Lode’s document converters. |
| `FileManager.processFrontMatter` | Await `portApp(context).fileManager.processFrontMatter(file, callback)` in commands and panels. The callback can change or delete keys in a nested JSON-compatible mapping. Use `portFrontmatter(context.notes)` in lifecycle hooks with the background-write grant. |
| `Vault.on` for create, modify, rename, and delete | Declare the `vault-change` hook. Each record includes an operation, kind, path, origin, and journal cursor. Lode moves also include the prior path. Disk changes arrive through periodic scans. Use `files.changes(cursor)` for replay. |
| `Plugin.loadData` and `Plugin.saveData` | Use `portData(context.storage)` for JSON data scoped to the open Lode project with `storage:project`. |
| `registerObsidianProtocolHandler` | Declare `protocolHandlers` and `protocol:global` in a trusted desktop plugin. Register `api.protocol.register` and update system links to `lode://plugin-global/<plugin-id>/<action>`. The user confirms delivery in the open approved project. |
| `registerCliHandler` | Declare `cliHooks` and `cli:hook` in a trusted desktop plugin. Use `api.cli.register` and invoke `lode --plugin-hook <plugin-id> <action> -- [args]`. The running app handles the request after confirmation. |
| `SecretStorage` | Use trusted `api.secrets` with `secrets:device`. Lode stores secrets on the device and scopes them to a project and exact release. |
| External folders and OS scheduling | Request a session folder handle with `api.externalFolders` on Android or iPhone. Use `api.backgroundJobs` for one-shot Windows jobs and `jobs` for restart-resumable project jobs. |
| `requestUrl` | Declare HTTPS origins and request `network:request`. Use `network.request` for bounded text or JSON requests. |
| `MetadataCache`, backlinks, Dataview-style refresh | Await `metadataCache.getFirstLinkpathDest(linkpath, sourcePath)` for wiki destinations, or `notes.resolveLink(sourcePath, target, false)` for Markdown destinations. Use `""` for `sourcePath` when there is no source note. `getFileCache(file)` includes UTF-16 ranges for headings, blocks, links, and embeds. Use `note-cache-change` to refresh after edits and `vault-change` to invalidate changed paths. Use `index-ready` when relying on indexed aliases or backlinks. |
| `registerBasesView` | Use trusted `api.bases.registerView` for live rows and settings in files and embeds. Subscribe to evaluated snapshots and use `publisher.plugin:id` as the saved view type. Sandboxed panels declare `baseViews` and fetch a page through `bases.query`. |
| Custom Bases calculations | Register a synchronous function with `api.bases.registerFormula`. Call it as `plugin["publisher.plugin/id"](...)` in filter, formula, or summary expressions. |
| Graph styling and layout | Port node coloring and positioning to trusted `api.graph.registerNodeColor` and `api.graph.registerLayout`. Layouts receive the visible nodes and links in Graph Explorer. |
| Plugin dependencies and cross-plugin calls | Declare versioned dependencies. Catalog installs resolve compatible providers across participating sources. Project approval remains per plugin. Discover active providers with `plugins.resolve` and call their declared services with JSON through `plugins.call`. |

For example, port an editor-menu action that selects the current line:

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';
import { portEditor } from '../sdk/porting';

export default {
  commands: {
    async 'select-line'(context) {
      const editor = await portEditor(context.editor);
      if (!editor) return;
      const { line } = editor.getCursor();
      await editor.setSelection({ line, ch: 0 }, { line, ch: editor.getLine(line).length });
    },
  },
} satisfies CommunityPluginModuleV15;
```

In the starter’s `manifest.json`, replace the sample hooks with `commands: [{ "id": "select-line", "title": "Select current line" }]` and `menus: [{ "command": "select-line", "surface": "editor" }]`. Remove the sample `pasteTransform` and use permissions `["editor:read", "editor:write"]`. Update the sample tests for your command, run `npm run check` and `npm test`, then install the package from `dist/`. Run the command in a Markdown editor and verify that it selects the line without changing the note. Try a line with emoji and try the command with editor write access denied.

For interactive Markdown tables, feature-detect `api.tables` in trusted plugins. Use `registerLiveTable` for Live Preview and `api.markdown.registerRenderHook('reading', ...)` for Reading view. Feature-detect `parseGrid` and `replaceGrid` for whole-table imports. Submit cell edits against the revision returned by `read()` rather than rewriting rendered HTML. Use `viewKey` for temporary filters across row edits, `setHiddenRows()` to apply them and `read().totals` for visible column sums.

## Adapt Node, Electron, and Obsidian host objects

Import the [typed adapters](https://github.com/lode-notes/lode/blob/main/packages/plugin-sdk/porting.ts) from `@lode/plugin-sdk/porting` or from `sdk/porting.ts` in the starter. Create an adapter inside each hook so it uses that invocation’s project and grants. File values expose `path`, `kind`, `name`, `basename`, `extension`, and the parent path. Use `kind` where source code checks `instanceof TFile` or `TFolder`. Obsidian imports and bundles require source changes.

- `vault.process(file, transform)` awaits a Markdown read, applies a synchronous transform once, and writes only if the text changes. `vault.append(file, text)` and `vault.modify(file, text)` use the same conflict-checked read and write. If the replacement is derived from a note you already read, use `vault.modify(file, expected, next)` or move the transformation into `vault.process` so it cannot overwrite a newer edit. Use `vault:read` and `vault:modify`, plus `vault:background-write` for lifecycle writes.
- `fileManager.processFrontMatter(file, callback)` applies a structured edit with the same grants and records it in the project’s undo history. The callback receives a mutable mapping and can return a promise. Read the original Markdown through `notes.read` for range-based work and normalize its BOM and line endings before using `getFileCache(file).positions`. [Vault events and frontmatter](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md#link-resolution-vault-events-and-frontmatter)
- `workspace.getActiveFile()` returns the focused Markdown note. In a file menu, `workspace.getTargetFile()` returns the clicked note or attachment; use `getTargetEntry()` to include folders and the project root. `vault.getRoot()` returns a folder value with path `""`; list its children with `vault.listChildren()`. `workspace.getLeaf(pane?)` exposes an existing pane, with `openFile(file)` and `focus()` behind `workspace:layout`. Use the `workspace-change` hook for notifications.
- `portEditor(context.editor)` returns `null` when the hook has no editor. Its reads use the original snapshot even after a write. `replaceSelection()` replaces the primary selection and places the cursor at the end of the replacement. Await `editor.transaction({ changes, selections, mainIndex })` to edit multiple selections together. Changes use the original positions and selections use positions in the resulting text. Omit `changes` for a selection-only transaction. A changed editor or selection causes the write to reject.

- For `node:fs/promises` and `node:path`, use `projectMarkdown(context)` and `projectPath` for visible project-relative Markdown files. Use the SDK attachment interfaces for binary data. Trusted views can save an edited attachment with `projectFiles.replace` when the host exposes it. Pass the original `projectFiles.stat` result to detect changes made since the file was opened.
- Trusted desktop views can poll an external folder selected by the user with `api.files.mounts` and compare modification stamps from `listFiles` and `stat` when available.
- QuickJS does not provide `Intl`. For ports that depend on locale-specific segmentation or sorting, choose a sandbox-compatible dependency or use the trusted WebView when the integration already needs it.
- For Electron dialogs and file viewers, declare panels. Use the host to open a modal, submit fields, and close on completion. Port a clipboard write in a trusted desktop view to `copyText(text)` inside the view's click handler. Use declared network origins for requests.
- Obsidian’s own mobile runtime also excludes Node and Electron APIs. Port native modules, arbitrary subprocesses, and Electron IPC integrations to a platform-specific design. [Obsidian mobile development](https://docs.obsidian.md/Plugins/Getting%20started/Mobile%20development)

## Run two community plugin ports

The starter includes MIT-licensed source ports with pinned upstream revisions and a manifest for each. Run `npm ci --prefix templates/github-plugin` and `npm run check:plugin:ports` from the Lode checkout. The check builds both `.lode-plugin` packages with the starter and runs them in the desktop QuickJS runtime with scripted host replies and permission checks.

| Source port | What the check covers |
| --- | --- |
| [Title Sync](https://github.com/sapegin/obsidian-title-sync/tree/0d143b071d8efc9ed99aa55af9d9ff2eb38f671e) | The `note-rename` event updates a matching H1, adds a missing H1 after frontmatter, and preserves a custom heading. It exercises conflicts and a denied background write. |
| [Case Formatter](https://github.com/dariocast/obsidian-case-formatter/tree/c94302abfdf3e9477f3c97120b00139080f57392) | Four case conversions through commands, Unicode length changes, multiple and backward selections, a preserved primary selection, missing editor, denied grants, and stale edits. |

Use the installed app to check actual undo, editor menus, project grants, and file renames. Use Android and iPhone devices to verify mobile behavior. See the [source ports and install steps](https://github.com/lode-notes/lode/tree/main/templates/github-plugin/src/examples/ports).

## Remaining integration gaps

| Area | Work remaining |
| --- | --- |
| Editor and Markdown | Sandboxed commands are declared statically; use a trusted availability callback for dynamic palette entries. Custom suggestion UI, larger editor snapshots, and arbitrary Markdown syntax trees still require adaptations. |
| Workspace and UI | Trusted views have their own mount and close lifecycle. Ports that rely on Obsidian’s leaf model, per-dialog key scopes, or native windows for scripted views still need redesign. |
| Platform services | Native watches on saved mounts, persistent or writeable mobile external folders, OS scheduling outside Windows, and plugin-owned URL schemes. |
| Compatibility and ecosystem | Grow the suite with rendering, indexing, custom views, and larger plugin ports. Add installed-app and device fixtures, versioned deprecation guidance, and a reviewable dependency-update preview. |

The comparison uses Obsidian’s published interfaces, including `WorkspaceWindow`, `SuggestModal`, `Scope`, `BasesView`, `SecretStorage`, and `registerCliHandler`. [Obsidian TypeScript declarations](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts)
