# Plugin development

Start with the [README](README.md) to build and install the starter. Use [`sdk/index.d.ts`](sdk/index.d.ts) as the API reference while editing [`manifest.json`](manifest.json) and [`src/index.ts`](src/index.ts). Sandboxed hooks run in QuickJS. Use the host context for filesystem, network, and editor operations. Browser and Node globals such as `document` and `process`, and the `Intl` API, are unavailable there.

## Localize all plugin UI

Use the plugin's `t(...)` for every plugin-authored UI string, including commands, dialogs, accessibility labels, notices, and errors. Use complete English keys and named placeholders. Add the translations to this plugin's `src/locales/<locale>.json`, one file per language. Bundle those files with the plugin; each package owns its own catalogs. For a working example and English fallback behavior, see [Localize your plugin interface](README.md#localize-your-plugin-interface).

## Match the manifest to your code

Replace `example.greeting` with a stable, lowercase `publisher.plugin-name` ID (segments up to 48 characters, total up to 96; `lode.` is reserved). Use a `major.minor.patch` version, a name, author, and short description. Use `apiVersion: 15`, `CommunityPluginManifestV15`, and `CommunityPluginModuleV15`. In your module’s default export:

| Hook | In `manifest.json` | In `src/index.ts` |
| --- | --- | --- |
| Command | `"commands": [{ "id": "hello", "title": "Say hello", "noteMenu": true }]` | A `hello` handler in `commands`, keyed by the same lowercase slug. `noteMenu` is optional and also adds the command to note context menus. |
| Panel | `"panels": [{ "id": "review", "title": "Review notes" }]` | A `review` handler in `panels` that returns a `PluginPanelView` with display blocks, buttons, or form fields. |
| Paste transform | `"pasteTransform": true` | A `paste` handler that receives `{ markdown, source, settings }` and returns Markdown. |

Remove declarations and handlers you don’t use. A paste-only plugin can omit `commands` and `panels` and use `"permissions": []`. Return the input Markdown unchanged for paste cases you don’t handle, and don’t retain pasted text.

The starter builds packages with `apiVersion: 15`. See the [compatibility guide](https://docs.lodenotes.com/settings/plugin-compatibility/).

## Host API and permissions

Commands and panels share the host APIs below. Only commands can call `ai.open`.

| In your hook | Manifest permission | Behavior |
| --- | --- | --- |
| `notice(text)` | None | Show a plain-text notice, up to 300 UTF-8 bytes. |
| `workspace.getContext()` | `vault:read` | Snapshot of the invocation source, focused note, clicked target note, open Markdown tabs, editor mode, and indexing status. A note menu command uses `targetNote` for the clicked note even when a different note is focused. |
| `notes.list()`, `notes.page(offset?, limit?)` | `vault:read` | Enumerate note paths and titles. `list()` rejects above 5,000 notes; `page()` defaults to offset 0 and 100 results, with a maximum of 200 per page. Use a short page as the end of the list. |
| `notes.search(query)` | `vault:read` | Up to 30 matches by path or indexed note text. Results can be partial while indexing. |
| `notes.metadata(path)` | `vault:read` | Read headings, tags, aliases, and properties supported by Lode’s property editor. Malformed frontmatter produces a `propertyError`; complex YAML values are omitted. |
| `notes.graph(path)` | `vault:read` | Up to 30 resolved Markdown neighbors with incoming/outgoing direction, a truncation flag, and the number of notes skipped by indexing. |
| `notes.read(path)`, `notes.open(path)` | `vault:read` | Read Markdown, including an open draft if present, or open the note in Lode. |
| `notes.create(path, markdown)` | `vault:write` | Create a new file. An existing file is never overwritten. |
| `notes.update(path, expected, markdown)` | `vault:modify` | Replace an existing note if its text still matches `expected` from `notes.read`, disregarding BOM and newline format. Lode keeps a recovery snapshot, preserves CRLF and BOM when present, and rejects conflicting changes. Usually request `vault:read` as well. |
| `editor.selection()` | `editor:read` | Read the invocation’s single selection or cursor as `{ path, from, to, text }`, with UTF-16 offsets. Returns `null` outside an editable Markdown target. |
| `editor.replaceSelection(markdown)` | `editor:write` | Replace that selection or insert at the cursor as one undoable edit. Rejects if the original editor, document, or selection is no longer current. Reading the selection requires its own permission. |
| `storage.keys()`, `storage.get(key)`, `storage.set(key, value)`, `storage.delete(key)` | `storage:project` | Store local strings across invocations. `get` returns `null` for a missing key. Values are scoped to the plugin and project on this device and are removed on uninstall. They are not encrypted or synced. |
| `ai.open(scope)` | `ai:ask` | Open the AI dialog when the official Lode AI package is installed and enabled for this project. The dialog returns no note text, credentials, or model output to the calling plugin. |

Use project-relative `.md` paths with `/`. Absolute paths, hidden files, symbolic links, and trash paths aren’t supported by the note methods. Paste transforms have no host access even when another hook in the same plugin has permissions. Every invocation starts fresh; `await` host calls and handle rejections rather than retaining a context between calls.

Stay well below 150 ms for paste or 5 s for commands and panels. Paste input/output, note text, and editor selections are limited to 256 KiB of UTF-8; a serialized host request or reply can be up to 1 MiB. Commands and panels can make up to 64 host requests per invocation. Storage keys are lowercase slugs of up to 48 characters; each project can store up to 128 keys per plugin, 16 KiB per string and 64 KiB total including serialization.

## Extend Markdown tables

Trusted v15 plugins on desktop and mobile can feature-detect `api.tables`. `registerLiveTable` mounts once per Live Preview widget, including widgets already open. Use `viewKey` for temporary state across widget replacements at the same note and table ordinal. Feature-detect `parseGrid(text)` for pasted Markdown or delimited text and `replaceGrid(revision, rows)` for one undoable rectangular replacement including the header. Replacement preserves alignment by index and rejects stale, filtered, read-only or formula tables. Coordinates are zero-based; row 0 is the header. `read()` returns Markdown values, including hidden rows, and `totals` sums visible numeric body cells per column (null if none). `onChange` coalesces content, visibility and selection notifications. Re-read after changes.

```js
api.tables?.registerLiveTable(table => {
  table.registerAction('Uppercase cell', ({ row, column }) => {
    const { revision, rows } = table.read();
    table.edit(revision, [{ row, column, value: rows[row][column].toUpperCase() }]);
  });
});
```

Edits share one undo step. Stale, invalid, hidden, read-only and unchanged batches return false. `setHiddenRows` replaces your filter; filters combine across plugins. Use `decorate` for CSS classes, `registerEditor` to open a custom editor for matching cells, and append controls to `toolbar`. Use the existing commands API for palette commands. Release external resources on `signal` abort or return a cleanup. Registrations end on unmount or plugin unload.

`getViewSetting` and `setViewSetting` use local JSON scoped by plugin, project, note and table ordinal. Pass `undefined` to remove a setting. Keep content in Markdown. `api.tables.registerFormula(name, aggregate)` adds a case-insensitive letters-only range function for TBLFM recalculation. Return a finite number synchronously from the supplied string values. Built-in names are reserved.

## Transform the editor selection

Declare `"permissions": ["editor:read", "editor:write"]` and a command with ID `uppercase`. Run it from the command palette or editor context menu after selecting text in Source or Live Preview. Explorer and Reading view note menus can target the note but don't capture an editor selection.

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';

export default {
  commands: {
    async uppercase({ editor, notice }) {
      const selection = await editor.selection();
      if (!selection?.text) {
        await notice('Select some Markdown first.');
        return;
      }
      await editor.replaceSelection(selection.text.toUpperCase());
    },
  },
} satisfies CommunityPluginModuleV15;
```

## Build a panel form

Declare up to 16 panels. Panel titles appear in the command palette. Declare `"panels": [{ "id": "find", "title": "Find notes" }]` and `"permissions": ["vault:read"]` for this example:

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';

export default {
  panels: {
    async find({ action, values, notes }) {
      const query = typeof values.query === 'string' ? values.query.trim() : '';
      const matches = action === 'search' && query ? await notes.search(query) : [];
      return {
        blocks: [
          { type: 'input', id: 'query', label: 'Search notes', value: query },
          { type: 'button', action: 'search', label: 'Search' },
          { type: 'list', items: matches.map(({ path }) => path) },
        ],
      };
    },
  },
} satisfies CommunityPluginModuleV15;
```

The first call gets `action: null`, `state: null`, and empty `values`. Clicking a button submits every current field by ID along with the action and optional previous state (up to 16 KiB of UTF-8). The new view replaces the old one; return field values explicitly to keep them across renders. `input` fields default to an empty string, `checkbox` to `false`, and `select` to its first option. Use unique lowercase slug IDs and action names up to 48 characters, at most 32 options per select, and at most 64 items per list. Text field values and list items may be up to 1 KiB of UTF-8 each. Views can have up to 64 blocks and 256 KiB of serialized output. For a button-only example, see [Custom panels in the SDK guide](https://github.com/lode-notes/lode/tree/main/packages/plugin-sdk#custom-panels).

## Add settings if users need them

Declare up to 16 fields in the optional `settings` array. Use a stable, unique lowercase slug ID (max 48 characters), a `label` (max 80), and an optional `description` (max 240). Choose `text` with a single-line default up to 256 UTF-16 code units, `toggle` with a boolean default, or `select` with up to 16 distinct nonempty options (max 80 characters each) and a default that matches an option. See the [settings examples](README.md#plugin-settings).

Lode renders the settings screen and stores the values in the app profile. Commands, panels, and paste transforms get a read-only snapshot keyed by ID. Keep IDs and options stable so saved preferences carry over.

All examples target Plugin API v15.

- [Lifecycle hooks, panels, and editor extensions](#lifecycle-hooks-panels-and-editor-extensions)
- [Workspace, vault, search, and services](#workspace-vault-search-and-services)
- [File operations, processes, and dependencies](#file-operations-processes-and-dependencies)
- [Trusted WebView integrations](#trusted-webview-integrations)
- [Settings, attachment views, mounts, and jobs](#settings-attachment-views-mounts-and-jobs)
- [Desktop panes, hotkeys, and the file tree](#desktop-panes-hotkeys-and-the-file-tree)
- [Nestable Markdown blocks and mobile editor extensions](#nestable-markdown-blocks-and-mobile-editor-extensions)
- [Bases layouts, formulas, and graph hooks](#bases-layouts-formulas-and-graph-hooks)
- [OS jobs, external folders, credentials, and desktop launches](#os-jobs-external-folders-credentials-and-desktop-launches)
- [Editor transactions](#editor-transactions)
- [Dynamic commands, menus, dialogs, suggestions, and tabs](#dynamic-commands-menus-dialogs-suggestions-and-tabs)
- [Link resolution, vault events, and frontmatter](#link-resolution-vault-events-and-frontmatter)
- [Inline Markdown, serializers, and render hooks](#inline-markdown-serializers-and-render-hooks)

See [Check your work](#check-your-work) for build, runtime, and app verification.

## Lifecycle hooks, panels, and editor extensions

### Lifecycle hooks

Declare `"events": ["project-open", "note-open", "note-save", "note-rename", "note-trash"]` (only the ones you need) and request `vault:read`. Implement the matching functions under `events`.

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';

export default {
  events: {
    async 'note-rename'({ event, log }) {
      await log('info', `${event.previousPath} → ${event.path}`);
    },
  },
} satisfies CommunityPluginModuleV15;
```

- `project-open` runs when an enabled plugin becomes available in an open project, including after a grant or reload. It carries no file path.
- `note-open` runs when a Markdown note becomes visible in a pane or is focused again after another tab or pane had focus.
- `note-save` reports Lode’s committed changes to existing Markdown notes, including autosave and vault undo. `note-rename` covers moves as well as renames and provides both paths. `note-trash` reports a committed move into Lode Trash.
- Lifecycle hooks can read notes, search, read attachments, access their own project storage, and log or show a notice. They cannot open tabs, modify project files, edit selections, or invoke AI. Use a command or panel action for those.

Events are per window, have a two-second runtime budget, and are best-effort when the project closes or the plugin queue fills. They do not replay external edits, Sync changes, or missed history.

### Workspace panels and toolbar actions

Add `"dock": "left"` or `"dock": "right"` to a panel declaration. The panel stays open as you move between notes, with one panel per side. Lode remembers the dock selections per project. A panel opens as a dialog in compact or focus layouts. The panel’s `state` is scoped to the open view; use project storage to keep data between sessions.

Add `"toolbar": [{ "kind": "panel", "id": "review" }, { "kind": "command", "id": "refresh" }]` to expose declared panels or commands in the workspace toolbar. IDs reference existing entries; use up to eight buttons per plugin. Toolbar commands receive `workspace.getContext().source === 'toolbar'`.

### Editor extensions

Request `editor:read` and declare `"editor": ["complete", "analyze"]` (or just the hooks you implement). The input includes path, Markdown, and settings; offsets are UTF-16 in the LF-normalized editor text.

```ts
export default {
  editor: {
    complete({ prefix }) {
      return prefix.startsWith('tod') ? [{ label: 'todo', insert: '- [ ] ', detail: 'Task' }] : [];
    },
    analyze({ markdown }) {
      const from = markdown.indexOf('FIXME');
      if (from < 0) return {};
      const to = from + 5;
      return {
        diagnostics: [{ from, to, severity: 'warning', message: 'Resolve this item' }],
        decorations: [{ from, to, style: 'highlight' }],
      };
    },
  },
} satisfies CommunityPluginModuleV15;
```

Suggestions appear for a typed word prefix or via **Ctrl+Space** and replace the prefix on selection. `complete` also receives `cursor` and `explicit`. Built-in wiki-link and slash completion take precedence. Return up to 30 suggestions. `analyze` runs after a short editing pause; return up to 100 diagnostics and 100 decorations, using `highlight`, `underline`, or `muted`. Hooks receive at most 256 KiB of Markdown. Each has a 150 ms budget and no host calls.

### Custom Markdown blocks and embeds

Request `vault:read`, declare `"renderers": [{ "id": "card", "kind": "block" }, { "id": "inline", "kind": "embed" }]`, and provide `render.card` and `render.inline` in your export. Include the manifest’s plugin ID in the note:

~~~~markdown
```plugin:example.dashboard/card
Configuration for this card
```

![[plugin:example.dashboard/inline optional argument]]
~~~~

The hook receives `{ kind, path, text, settings }` and returns `{ text: 'Displayed text' }` or `null` to retain the fallback. The result is displayed as plain text in Reading view and Live Preview. Hooks run without vault or editor calls, with a 150 ms budget and a 16 KiB UTF-8 limit on input and output. If a plugin is unavailable or the hook fails, the fence content or embed label remains visible.

### Structured vault operations and search

| API | Permission | Behavior |
| --- | --- | --- |
| `notes.searchPage({ query, tags, properties, matchCase, offset, limit })` | `vault:read` | Ranked Markdown results from the project’s live index, including drafts. Query uses Lode’s search syntax. Additional tags and properties are AND filters. Each property has `name` and optional string `value`; omit `value` to test existence. Defaults: offset 0, page size 20; maximum 50. |
| `notes.updateProperties(path, expected, properties)` | `vault:modify` | Set or remove editable frontmatter properties as one undoable change. A change is `{ name, value: { type, input } }` or `{ name, value: null }`. |
| `notes.editBatch(edits)` | `vault:modify` | Edit up to 32 distinct existing notes as one vault change. Each entry has `path`, `expected`, and either `markdown` or a list of up to 32 `properties`. |
| `attachments.page(offset?, limit?)`, `attachments.read(path)` | `vault:read` | List project-relative attachment paths (default 100, max 200), or read up to 512 KiB as base64. Regular files only. |
| `log(level, message)` | None | Write up to 1 KiB to the session log at `debug`, `info`, `warn`, or `error`. Available in commands, panels, and lifecycle hooks. |

Search results include `total`, `nextOffset`, `indexing`, known index read failures (`skipped`), and up to eight matching passages per result. Each passage provides one-based `line`, `from`/`to` UTF-16 offsets, and `before`, `text`, and `after` snippets. Filter-only matches can have no passages. `moreMatches` indicates omitted passages. Pages are evaluated against the current index, so edits or continued indexing can move results between requests.

Read each note before editing and pass the returned text as `expected`. Lode checks the expected text before committing, preserves supported YAML formatting, and records the batch in the project’s recovery journal. A conflict prevents the batch from applying. Run **Undo last project change** to revert a successful edit; this history is separate from editor undo.

## Workspace, vault, search, and services

Set `apiVersion: 15` and use `CommunityPluginManifestV15` and `CommunityPluginModuleV15`. See the [compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/) and [Obsidian migration guide](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/). All hooks start with fresh JavaScript state.

### Lifecycle and background writes

Declare the new names in `events` and request `vault:read`. Add `sync:events` for Sync. Every hook gets its typed `event` payload.

| Event | Payload and trigger |
| --- | --- |
| `project-close` | No path. Runs just before switching away from a local project or a graceful desktop window close. Best-effort, with a shared deadline during close. |
| `file-create`, `file-restore` | `{ path, kind }`; a supported Lode file operation creates a project entry or restores one from Trash or vault history. `kind` is `note`, `folder`, or `attachment`. |
| `metadata-change`, `link-change` | `{ path }`; analyzed changes to saved Markdown properties, tags, aliases or headings, or to outgoing project links. |
| `external-edit` | `{ path, change }`; Lode detects an external create, modification, or deletion. Detection is periodic while the app is open; it is not an OS watcher or a complete filesystem history. |
| `sync` | `{ status, changed? }`; active local-folder Sync rounds that report changes, and transitions into a working or error state. No account data or error details are exposed. |
| `query-change` | `{ id, page }`; initial and changed snapshots for a live query owned by the plugin. |

For background vault mutations, request both `vault:background-write` and the operation’s permission (`vault:write`, `vault:modify`, `folders:write`, or `attachments:write`). Users enable the background grant separately in **Installed → Project access**. Mutations performed by lifecycle hooks do not trigger another lifecycle round of file events. `project-close` and `query-change` cannot write to the vault. Events do not open UI, invoke editor actions or services, or stream attachment writes. Event hooks have a two-second runtime budget. Prefer short, idempotent handlers and handle permission denials.

### Workspace and editor

- Declare a panel with `"dock": "tab"` for a custom tab. Omit `dock` for a dialog or use `"left"`/`"right"` for docked views. Open any declared panel with the command palette, `toolbar`, or `workspace.openView(id)` from a foreground hook. `workspace.openDialog(id)` opens the same panel as a modal regardless of its placement. The host opens the requested view after the hook completes; button actions and form values are sent to later panel invocations. Custom tabs are session views.
- Declare `menus: [{ "command": "your-command", "surface": "editor" }]` using a declared command ID. Surfaces are `note`, `editor`, `preview`, `folder`, and `attachment`. `workspace.getContext()` includes `menu` and the project-relative `targetPath`; an attachment or folder is not considered a `targetNote`.
- `editor.selections()` (`editor:read`) returns ranges and the primary index. Use `editor.transact(changes)` (`editor:write`) for up to 64 sorted, nonoverlapping `{ from, to, insert }` changes, all in original UTF-16 document coordinates. The transaction is one editor undo step and is rejected when the snapshot is stale.
- Diagnostics can contain up to four `fixes: [{ label, changes }]`. Request `editor:read` to analyze and `editor:quick-fix` to show the fixes. Use **Plugin quick fixes** below the editor to review them. A fix applies only after the user chooses it and while the original Markdown is still current.
- Renderers can return `buttons: [{ label, action }]` (up to eight) and a string `state` (up to 16 KiB). A button calls the same renderer with `interaction: { action, state }`. Initial renders receive `interaction: null`. Output remains plain text and host-owned buttons, and renderer hooks still have no host calls.

### Vault, search, and services

| API | Grants and behavior |
| --- | --- |
| `folders.page(offset?, limit?)`, `folders.create(path)`, `folders.move(path, destination)` | Listing uses `vault:read`; creation and relocation use `folders:write`. The parent must already exist. Moving a folder moves its contents and updates project links. |
| `attachments.page`, `attachments.read`, `attachments.readChunk(path, offset?, length?, version?)` | Attachment reads require `attachments:read`. Chunk reads return base64 `data`, total `size`, `version`, and `nextOffset` (`null` at EOF). Pass the version when continuing and handle file changes. Each chunk is at most 512 KiB. |
| `attachments.beginWrite(path, expectedVersion?)`, `writeChunk(data)`, `finishWrite()`, `move(path, destination)` | `attachments:write`. Create in an existing folder, or supply a version from `readChunk` to replace an existing file (also requires `attachments:read`). Chunks use base64, up to 512 KiB each, within one hook’s five seconds and 64 host calls. Unfinished writes are discarded on hook exit. Moves update project links. |
| `history.undo()`, `history.redo()` | `vault:modify`, plus `attachments:write` for changes touching attachments. Replays the project’s last ten recorded vault changes (including `notes.editBatch`) with conflict checks. New recorded edits clear redo. File creation, relocation, and streams themselves are outside this history. |
| `search.page({ query, scope, ... })` | `vault:read`. `scope` defaults to `notes`; `attachments` and `all` also need `attachments:read`. Results distinguish notes and attachments. Indexed PDF pages, image OCR and transcript matches include a `location`. Indexing and existing OCR settings determine which passages are available. |
| `search.subscribe(id, options)`, `search.unsubscribe(id)` | Same grants as search. Declare up to 16 `queries` IDs and `query-change` in the manifest. Subscribe from a command, panel, or `project-open`. Changes to the result page deliver a fresh hook; subscriptions are scoped to the active project window and do not survive closing it. |
| `plugins.call(pluginId, endpoint, data)` | `plugins:call`. Target must be enabled in the same project and declare the endpoint in `services`. The service gets `{ caller, data, settings }` in a fresh sandbox, has no host calls, and returns JSON. Input and output are each capped at 32 KiB and execution at 150 ms. |

Set `"platforms": ["desktop", "mobile"]` to opt into both platform families. Mobile runs opted-in hooks in local projects while the app is open; use touch-friendly UI and test on the devices you advertise. Omit this field for desktop-only packages. AI and terminal permissions cannot be declared for mobile.

## File operations, processes, and dependencies

Use `apiVersion: 15`, `CommunityPluginManifestV15`, and `CommunityPluginModuleV15`. The starter package format is still 1. Enable individual capabilities in **Installed → Project access**. Process execution, network access, and background writes start off. Opt into mobile with `platforms` and exercise the hooks on your supported devices.

### Views, editor, and layout

- Declare `html: true` on a panel with `views:html` and return `{ blocks, document: { html, css } }`. The view accepts up to 128 KiB of HTML and 32 KiB of CSS in an isolated document. Styles stay in the view. Scripts and external resources are disabled. Use the panel’s ordinary blocks for actions and form inputs.
- Set `dock: "tab"` and `persistent: true` with `storage:project`. Return `state` to restore it when the tab opens again. State is kept on this device per project and package release. A saved workspace can include these tabs and reopen them while the plugin and its storage grant are active.
- Set a toolbar item’s `location` to `workspace` (default), `note`, or `status`. Each item targets one declared command or panel.
- Request `editor:extensions` to contribute `keybindings: [{ "key": "Mod-Shift-J", "command": "jump" }]` and `editorMarks: [{ "text": "TODO", "style": "highlight" }]`. Bindings use CodeMirror modifier names and follow core and user shortcuts in precedence. Marks use literal text with optional `caseSensitive` and a `highlight`, `underline`, or `muted` style. Keep using `editor.analyze` for document-dependent diagnostics and decorations.
- Request `markdown:postprocess` and declare `postprocess: true`. Implement `postprocess({ path, html, settings })` to return replacement HTML or `null`. It runs after Markdown rendering and before content hydration in Reading view and Reading view embeds. Lode sanitizes each result. Hooks have a 150 ms budget and a 256 KiB input and output budget. If a hook fails or the note exceeds the limit, Lode keeps the last valid rendering.
- Request `workspace:layout` to inspect `workspace.layout()` and call `workspace.apply(action)` from a command or panel. Actions split or focus Lode’s two note panes, set a pane’s Markdown mode, or open, close, and move tabs. Project file tabs also require `vault:read`. To address one of your custom tabs, use `plugin-view:<plugin-id>/<panel-id>`.

### Processes, scheduling, and HTTPS

Grant `process:run` to keep one sandbox for commands, panels, and lifecycle hooks while the project window stays open. Keep runtime state in module scope. Get a new context on every callback and use it within that callback. A failed hook, changed grant or release, or closed project can reset the process. Paste, Markdown, editor, renderer, and service hooks continue to use fresh, bounded sandboxes.

Declare `events: ["timer"]` and up to 16 IDs in `timers`. Call `process.schedule(id, delayMs, repeat?)` from a host hook and handle `events.timer` with `event.id`. The delay is 250 ms to 24 hours. Repeating timers wait until the previous callback has finished, and the same ID replaces an existing schedule. Use `process.cancel(id)` to cancel it. Timers run while Lode has the granted project open, and background writes still use the separate `vault:background-write` grant.

Request `network:request` and list exact HTTPS origins such as `https://api.example.com` in `networkOrigins`. `network.request(url, { method, contentType, headers, body })` returns `{ status, contentType, body }`. The grant covers only the listed origins. The adapter supports UTF-8 text and JSON bodies up to 128 KiB and the `authorization`, `accept`, `if-match`, and `if-none-match` request headers. Redirects and ambient cookies are disabled. Handle non-2xx statuses, honor hook deadlines, and catch network errors so offline work remains usable.

### File lifecycle and transfers

| API | Grants and behavior |
| --- | --- |
| `files.list(folder?, offset?, limit?)` and `files.stat(path)` | `vault:read`. The adapter covers regular project-relative files and folders. Use the existing note and attachment APIs to read or write contents. |
| `files.move(path, destination)`, `files.trash(path)`, `files.restore(id)` | `vault:modify`, plus `attachments:write` or `folders:write` for that kind. Trash returns the ID accepted by restore. Restore uses the original available path. Folder trash covers up to 4,096 regular entries. A folder containing hidden files or symlinks is ineligible. Moves and their Markdown link changes share one undo entry. |
| `attachments.move`, `folders.move` | These record a vault change and require their operation grants. History replay needs `vault:modify` and the applicable kind grant. |
| `files.changes(after?)` | `vault:read`. Omit the cursor to get the current position. Pass a saved cursor to read up to 100 changes and continue while `more` is true. Keep the cursor only after successfully processing its page. A `reset` result means the cursor is outside the retained log. Rescan and save the returned position. |
| `transfers.begin(path, expectedVersion?)`, `transfers.write(id, offset, data)`, `transfers.finish(id)`, `transfers.cancel(id)` | `attachments:write`, plus `attachments:read` for replacement. Data is base64. Start at offset 0 and use the next offset returned by each write. Transfers can span commands, panels, or timer callbacks in one open project. Size limits are 512 KiB per chunk and 256 MiB total. The destination is verified again at finish. Transfers expire after 10 minutes of inactivity or when project access ends. |

Declare `files-changed` to receive a signal when the journal advances. The device retains up to 1,024 changes per project. Lode records editor and file actions and reconciles disk snapshots while a plugin with file journal access has the project open. A later scan can report net changes made while the app was closed. Disk scans can coalesce intermediate changes and report external moves as deletion and creation. Treat `files-changed` as a wake-up and replay from your stored cursor. Its hook can read the project and update plugin storage.

### Versioned dependencies

Declare required providers with `dependencies: [{ "id": "author.provider", "minVersion": "1.2.0", "maxVersion": "2.0.0" }]`. `maxVersion` is optional and exclusive. Catalog installs and updates reuse compatible installed providers and resolve missing ones across the installation catalog, the official catalog when available, and enabled catalogs already used by the profile. Format 2 catalogs support multiple releases. Publish a compatible release of each provider and keep its publisher stable. File imports use the installed dependency set. Each provider needs its own project approval before the dependent can run. A missing or incompatible release or dependency cycle appears in the installed plugin’s diagnostics. With `plugins:call`, `plugins.resolve(id)` returns an active provider’s version, API version, and service IDs, or `null`. Exchange JSON through `plugins.call` and handle a provider becoming unavailable.

## Trusted WebView integrations

Use `apiVersion: 15` and `CommunityPluginManifestV15`. Keep inherited sandboxed hooks in the default export of `src/index.ts` using `CommunityPluginModuleV15`. For an entirely trusted plugin, use `export default {};` in that file.

To run code in Lode’s desktop WebView, add `"app:trusted"` to `permissions`, set `"platforms": ["desktop"]`, and export a named `activate` from `src/webview.ts`. Trust is off by default and granted per project and exact release checksum. Each rebuilt or updated trusted package requires approval. This code has access to the window, Lode’s DOM, and desktop APIs available to the app. Publish sandboxed hooks when they cover your use case. Never evaluate code obtained from project notes, protocol arguments, or remote services.

```ts
import { EditorView } from '@codemirror/view';
import type { TrustedPluginContextV15 } from '../sdk/index';

export function activate(api: TrustedPluginContextV15) {
  api.addStyle('.example-panel { padding: 1rem; }');
  api.codeMirror.register(EditorView.lineWrapping);
  api.workspace.registerView('summary', 'Project summary', (container) => {
    container.className += ' example-panel';
    container.textContent = 'Project summary';
  });
  api.workspace.registerWidget('status', (container) => {
    const button = api.document.createElement('button');
    button.textContent = 'Project summary';
    button.onclick = () => { void api.workspace.openView('summary'); };
    container.append(button);
  });
}
```

The starter resolves imports of `@codemirror/state`, `@codemirror/view`, and `@codemirror/language` to the host’s module instances in the WebView bundle. Custom build tools can use `api.codeMirror.state`, `view`, and `language` directly. CodeMirror extensions must share the host’s instance of `@codemirror/state`. Keep a bundled copy out of dependencies that build extension objects.

| API | Behavior |
| --- | --- |
| `document`, `addStyle(css)`, `signal`, `onDispose(fn)` | The activation signal aborts on project switch, deactivation, grant revocation, or release change. Registrations and styles added through the API are removed. Register cleanup for your listeners, timers, and direct DOM changes. |
| `workspace.getLayout()`, `setLayout(tree)`, `openFile(path, pane?)` | A leaf is `{ pane: 0 }`. A split has `{ direction, first, second, ratio? }`. Horizontal places children side by side. Vertical stacks them. Use consecutive unique pane indices from 0, up to eight panes. Ratios range from 0.1 to 0.9. Pass `null` for the standard workspace layout. Saved workspaces retain the tree. |
| `workspace.registerView`, `openView`, `registerFileViewer`, `registerWidget` | Mount callbacks receive an element and `{ path, signal }`. Return cleanup when needed. File viewers are matched by lowercase extension, with the first registered handler winning. Widgets mount in `workspace`, `note`, or `status` and remount on path changes. Scripted tabs are transient. |
| `workspace.registerFileViewer(extension, mount, { searchText })` | Available on desktop and compatible mobile builds. Feature-detect on older mobile API v15 hosts. With `attachments:read`, a trusted viewer can return `{ text, label, locator }` passages to Project Search for its attachment type. The host caches passages by file version and plugin release. Mounts receive `destination` for link fragments and search hits, with UTF-16 `from`/`to` offsets relative to the indexed passage for search hits. Keep locators stable and honor the cancellation signal. |
| `workspace.registerAttachmentSearch?.(extension, mount, searchText)` | Contribute the same passages on compatible desktop builds and mount only when opening a Project Search hit. Ordinary opens use the regular viewer. Requires `attachments:read`. |
| `registerMarkdownHook(surface, mount)` | Use `reading` for the rendered note body, `live-preview` for rendered CodeMirror block and asset widgets, or `export` for the rendered document used in HTML, print, PDF, and Pandoc export. Hooks are synchronous. Export serializes the resulting HTML. Use [render hooks](#render-hooks-and-cleanup) to receive a mount for each nested note embed. |
| `registerProtocolHandler(action, fn)` | Handle `lode://plugin/<plugin-id>/<action>` from Markdown links and the desktop app’s registered scheme. Handlers receive a `URL`. Treat its parameters as external input. Desktop packaging controls OS scheme registration. |
| `files.read(path)`, `files.attachmentVersion(path)`, `files.watch(fn)` | Read bytes up to 256 MiB, get an attachment replacement version, or subscribe to native project events. The watcher returns a cleanup function. Event ordering and grouping depend on the OS. Use the file journal when you need replay. |
| `files.mount()` | Opens a folder picker. The returned handle lists, reads, writes, and watches paths relative to that folder. Mounts are outside the project index and end when closed or when trusted access ends. Pick the folder again after restarting. |
| `files.deletePermanent(path, options?)` | Requests confirmation for a project-relative path before deleting it outside Lode Trash. Set `{ recursive: true }` to request deletion of a folder and its contents. |
| `transfers.begin`, `list`, `write`, `finish`, `cancel` | Restart-resumable attachment writes for the same project and installed plugin identity. Use `list()` to recover IDs and byte offsets. Write `Uint8Array` chunks of 1–512 KiB, up to 256 MiB per transfer. There are four pending transfers per plugin and project. Use `files.attachmentVersion(path)` when replacing a file. Lode checks the destination again at commit. |

Example of a nested layout with a note beside two stacked panes:

```ts
await api.workspace.setLayout({
  direction: 'horizontal', ratio: 0.6, first: { pane: 0 },
  second: { direction: 'vertical', first: { pane: 1 }, second: { pane: 2 } },
});
```

## Check your work

Update `tests/plugin.test.mjs` for your behavior and keep `tests/package.test.mjs` to verify the bundle, catalog entry, checksum, and exports. Run `npm run check` and `npm test`. Install the rebuilt `dist/*.lode-plugin` in a disposable desktop project and exercise the relevant hook. Where it applies, try denying permissions, changing settings, or pasting Markdown with formatting. In your PR, list the tests you ran and give desktop verification steps for anything you couldn’t test.

For rapid iteration, run `npm run watch` in the plugin folder. In **Settings → Community plugins → Installed**, select **Watch local package…** and choose the built file. Sandboxed rebuilds with the same manifest (apart from the release version) use their existing project grant. Trusted rebuilds require new approval. Watch mode is session-local, stops on project changes, and follows one file path. Select the new output file if the package filename changes. **Plugin logs** shows recent hook failures and `log()` output, and each installed entry shows why project access is allowed or blocked.

If you have a Lode source checkout and the desktop Rust prerequisites, exercise a package in Lode’s actual QuickJS runtime from the Lode root:

```sh
npm run check:plugin -- path/to/package.lode-plugin
```

The harness validates the native manifest and runs each declared sandboxed hook once with deterministic mock host replies and default settings. An optional second argument is a JSON array that replaces the default invocations. Entries can be raw invocation objects such as `{"kind":"command","command":"format"}` or scenarios with an `invocation` and ordered `calls`. Each call specifies the expected `operation` and `args` and its `reply` as `{"ok":true,"value":null}` or `{"ok":false,"error":"message"}`. A scenario can withhold manifest permissions with `without` and assert an expected thrown message with `error`. Run `npm run check:plugin:ports` from the Lode root to build and exercise both [upstream plugin ports](src/examples/ports/README.md).

Use the installed app for live UI, filesystem, and project permission prompts.

Use the [starter release guide](README.md#publish-a-plugin) to enable automatic releases from `main`, publish with a version tag, or add a gallery screenshot. Submit the published catalog entry for your first listing and each update with its SHA-256 intact.
## Settings, attachment views, mounts, and jobs

Use `CommunityPluginManifestV15` and `CommunityPluginModuleV15` with `apiVersion: 15`. Add `"platforms": ["desktop", "mobile"]` for portable sandboxed contributions. Use [the trusted WebView entry point](#trusted-webview-integrations) for desktop integrations that need direct DOM access or raw CodeMirror extensions.

### Settings pages, modals, and workspace events

- Declare `settingsPages: ["preferences"]` and a panel with that ID. Lode opens the panel from the plugin’s installed entry. Use `storage:project` for project preferences and manifest `settings` for profile-wide fields.
- Call `workspace.openModal("edit", initialState)` from a command or a panel action. The host opens the declared panel after the hook succeeds. Its first invocation receives the optional state string, up to 16 KiB of UTF-8. Return `close: true` after a successful modal action to dismiss it. Use ordinary form blocks for inputs and validation messages.
- Register command menus with `surface: "file-tree"` for file and folder rows or `"file-tree-root"` for the root menu. With `vault:read`, read the clicked `targetPath` from `workspace.getContext()`. The project root uses the empty path.
- Subscribe to `workspace-change` for the active path, note mode, focused pane, and up to 128 open project paths. Subscribe to `index-ready` when you need an event after indexing completes. Both require `vault:read`. Continue to use file and metadata events for incremental updates.

### Markdown, Bases, graph, and attachment views

Declare `markdownSyntax: [{ "id": "term", "style": "highlight" }]` and request `editor:extensions`. If your plugin ID is `example.reference`, write `:example.reference/term[Example term]` in a note. Lode parses the literal text in Source and Live Preview, renders it in Reading view and rendered HTML or Pandoc exports, and indexes the payload for `syntax:"Example term"`. Available styles are `highlight`, `underline`, and `muted`. The payload is one line of up to 1024 characters and contains no brackets. Raw Markdown exports retain the source spelling.

With `vault:read`, `bases.query(path, viewName, offset, limit)` evaluates a `.base` view over indexed Markdown notes and returns column names, page rows, total rows, and indexing status. It defaults to the first view and returns up to 50 rows per request with up to 32 columns. Declare `baseViews: ["summary"]` to use the `summary` panel when a `.base` view sets `type: example.reference:summary`. Read the base path and selected view name from `workspace.getContext().targetPath` and `targetView`.

Call `graph.neighborhood(path)` for direct incoming and outgoing links. `graph.page(offset, limit)` returns pages of project notes with up to 32 resolved outgoing note paths per row. The `truncated` field marks rows with additional links. Declare `graphPanels: ["related"]` to show your panel below the local graph. The panel receives the graph's note as `workspace.getContext().targetPath`.

To provide a portable attachment viewer, declare `fileViews: [{ "extension": "log", "panel": "reader" }]`, plus `vault:read` and `attachments:read`. Use `workspace.getContext().targetPath` and the attachment read APIs in the panel. Lode opens the attachment in the first active matching viewer. Trusted desktop viewers take precedence. Markdown, Bases, and Canvas keep their host views.

### Trash and jobs

Call `files.restoreTo(trashId, destination)` to restore a plugin trash entry to an unused path in an existing project folder. The destination must preserve the entry kind. The host checks file grants and integrates the restore with vault undo and redo. Folder and attachment restores require their corresponding write grant in addition to `vault:modify`.

Declare `jobs: ["refresh"]`, `events: ["job"]`, and the `process:run` capability. Call `jobs.schedule("refresh", { path: "Inbox.md" }, delayMs)` and implement `events.job`. The hook receives `key`, `task`, `data`, and `attempt`. Payloads are limited to 8 KiB of JSON, delays to 30 days, and the queue to 32 jobs per plugin release and project. Use the job key as an idempotency key. A crash between doing work and acknowledging it can cause a retry. Rejected or interrupted jobs retry up to five attempts. Inspect jobs with `jobs.list()` and remove pending or failed entries with `jobs.cancel(key)`. Job writes still require `vault:background-write` and the relevant write grant.

The profile stores queued work across restarts. Dispatch runs while the matching project is open and the same plugin release has its process grant. After an application exit or mobile suspension, overdue jobs run when the project becomes available again.

### Saved external folders on desktop

Use `TrustedPluginContextV15` from a trusted desktop entry point. `api.files.mounts.request()` opens a native consent prompt and folder picker. It requests read access by default. Pass `"read-write"` for a workflow that writes files. The result contains an opaque grant ID. Use `mounts.list()` to find grants for this project and exact release, then `mounts.open(id)` to obtain a handle. Use `list(folder, offset, limit)` for pages of up to 200 entries and `read(path)` or `write(path, bytes)` for files up to 16 MiB. Close the handle when finished. The app closes handles when the trusted plugin unloads.

To poll a folder outside the project, call `request('read', { outsideProject: true })`. Compatible desktop builds expose `mount.listFiles(offset, limit)` and `mount.stat(path)` for regular files immediately inside such mounts. Use the returned `nextOffset` until it is `null`. Compare `stamp` across polls and recheck it around reads to detect edits. These methods do not follow symlinks or provide native watch events.

Saved mount paths are relative to the selected folder. Lode checks the project, release, physical directory identity, and access mode on each request. Users can revoke grants for any release under **Installed → Project access → Saved external folders**. The `files.mount()` picker continues to provide session mounts with native watch support.

### Porting existing plugins

The [typed porting example](src/examples/porting.ts) uses the [async adapters](sdk/porting.ts) to read metadata and open a modal from a file-tree command. Replace the starter manifest with the example’s exported manifest and re-export its default from `src/index.ts` to package it. See the [Obsidian migration guide](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/) for Node, Electron, and host object mappings.

## Desktop panes, hotkeys, and the file tree

Use `CommunityPluginManifestV15` with `"apiVersion": 15`. For the UI APIs below, declare `"platforms": ["desktop"]` and `"permissions": ["app:trusted"]`, and export `activate(api: TrustedPluginContextV15)` from `src/webview.ts`. Trusted registrations belong to the current window and project. Use their returned cleanup functions to remove individual registrations, or rely on Lode to remove them when the entry point unloads.

| API | Behavior |
| --- | --- |
| `workspace.getPanes()` | Read the current split tree, focused pane, tabs, and Markdown modes. Pane indices are zero-based and can change after a pane closes. |
| `workspace.getPanes().paneIds` | When present, these window-local IDs follow their panes through index changes. Resolve an ID to its current index before using index-based methods. IDs expire when panes close. |
| `workspace.openFile(path, pane, { preserveFocus: true })` | Activate a file in another pane while leaving workspace focus where it is. |
| `workspace.registerTabBadge?.(paneId, path, { text, tooltip?, tone? })` | Decorate an open tab with a plain-text badge of up to 32 characters. Dispose the registration when it no longer applies. |
| `workspace.splitPane(pane, direction, ratio?)` | Split an existing pane and focus the new one. Returns its index, or `null` when unavailable. The limit is eight panes. A horizontal split places the panes side by side. A vertical split stacks them. The ratio is the original pane’s share from 0.1 to 0.9. |
| `workspace.closePane(pane)` | Merge its tabs into the previous pane, or into the next pane when closing pane zero. A workspace always has at least one pane. |
| `workspace.focusPane`, `setPaneView`, `moveTab`, `closeTab` | Focus a pane, switch its Markdown mode, and move or close tabs by path. Use the paths from `getPanes()` for existing scripted tabs. |
| `windows.current()`, `windows.openProject()`, `windows.openFile(path, options?)` | Get the current window’s ID and kind, open the current project again, or open a project file in a new native window. Pass `{ moveFromPane: pane }` to close the source tab after the destination opens. Pass `view` to choose the new window’s Markdown mode. Pane and window mutations return booleans unless otherwise specified. A window launch can reject with an error. |
| `dialogs.suggest(options)` | Show a single-choice list with keyboard and pointer selection. Search matches words in labels, details, and keywords. Returns the selected ID or `null` on dismissal, unload, or when another dialog is open. |
| `hotkeys.register({ key, scope, run })` | Use Lode shortcut syntax and scope a shortcut to `"editor"`, `"reading"`, `"file-tree"`, `"workspace"`, or `{ view: "your-view-id" }`. Workspace shortcuts skip text fields. Lode shortcuts take priority, followed by matching local scopes and then workspace scope. Within a scope, the first matching registration wins. |
| `fileTree.registerBadge(path, { text, tooltip?, tone? })` | Put a plain-text badge of up to 32 characters on a file, folder, or project root. Use `tone: "accent"` to emphasize it. |
| `fileTree.registerDropTarget({ path, label, accepts?, onDrop })` | Handle project-tree pointer drags onto a particular row. Return a synchronous boolean from `accepts(source)` to limit which items highlight the target. The first accepting registration handles the drop. Its handler receives project-relative source and target paths and their kinds. Lode’s ordinary move action applies when no plugin accepts the drop. Use an empty path for the project root. |

```ts
import type { TrustedPluginContextV15 } from '../sdk/index';

export function activate(api: TrustedPluginContextV15) {
  api.fileTree.registerBadge('Inbox.md', { text: 'Inbox', tooltip: 'Review unfiled notes', tone: 'accent' });
  api.hotkeys.register({
    key: 'Mod+Alt+I',
    scope: 'workspace',
    async run() {
      const choice = await api.dialogs.suggest({
        title: 'Open the inbox',
        items: [
          { id: 'pane', label: 'Open beside the current tab', keywords: ['split'] },
          { id: 'window', label: 'Open in a new window' },
        ],
      });
      if (choice === 'window') await api.windows.openFile('Inbox.md');
      if (choice === 'pane') {
        const pane = await api.workspace.splitPane(api.workspace.getPanes().focusedPane, 'horizontal');
        if (pane !== null) await api.workspace.openFile('Inbox.md', pane);
      }
    },
  });
}
```

## Nestable Markdown blocks and mobile editor extensions

Use `CommunityPluginManifestV15` with `"apiVersion": 15`. Declare `editor:extensions` and a `markdownBlocks` array of up to 16 unique IDs. Each declaration has a `body` of `"markdown"` or `"literal"`. For example, a package named `example.notebook` can declare `"markdownBlocks": [{ "id": "card", "body": "markdown" }, { "id": "query", "body": "literal" }]`.

Start a block with three to twelve colons, a space, `publisher.plugin/id`, and an optional single-line argument. Close it with the same number of colons on a line by themselves. Use a longer fence outside a shorter fence to nest blocks. Markdown bodies can contain ordinary Markdown and blocks declared by any active plugin. Literal bodies display as code. An open block extends to the end of its container until the closing fence is entered. Lode preserves the fence and body in the saved note. A package that only declares syntax can export `{}` from `src/index.ts`.

In the editor's syntax tree, a top-level custom block or one nested in a custom Markdown body has a `PluginBlock` node. Its children include `PluginBlockFence` and a `PluginBlockBody` or `PluginBlockLiteral` node when the block has content.

```markdown
:::: example.notebook/card Field notes
The measurements below are **preliminary**.

::: example.notebook/query
sample = river-12
:::
::::
```

Trusted plugins can also register one synchronous HTML serializer for each of their declared blocks. Request `app:trusted` and export `activate` from `src/webview.ts`. The callback receives the namespaced `name`, `argument`, source `body`, `closed` flag, and `html` from Lode's default body rendering. Return HTML to customize Live Preview, Reading view, note embeds, and rendered document export. Returning `null` or throwing uses the default output. Lode sanitizes the resulting HTML. Use `textContent` or escape text when including a note's argument or literal body in HTML.

```ts
import { EditorView } from '@codemirror/view';
import type { TrustedPluginContextV15 } from '../sdk/index';

export function activate(api: TrustedPluginContextV15) {
  api.codeMirror.register(EditorView.editorAttributes.of({ 'data-notebook-editor': 'true' }));
  api.markdown.registerSerializer('card', ({ argument, closed, html }) => {
    if (!closed) return null;
    const title = api.document.createElement('strong');
    title.textContent = argument;
    return `<aside>${title.outerHTML}${html}</aside>`;
  });
}
```

Declare `"platforms": ["desktop", "mobile"]` or `["mobile"]` to run a package on Android and iPhone. After users grant trusted access for that release and project, the same WebView entry point can register CodeMirror extensions for Source and Live Preview on phones. Use the starter's shared CodeMirror imports so extension objects use the host's modules. Check `api.platform === 'desktop'` before calling workspace, native file, window, or other desktop APIs. Registration handles remove contributions when called. Lode also removes registrations when the plugin unloads or the project changes. Test your extension with touch, hardware input, and text composition on the platforms you advertise.

## Bases layouts, formulas, and graph hooks

Set `apiVersion` to `15` and declare `app:trusted` for live Bases views, formula functions, and Visual Workspace graph hooks. Export `activate(api: TrustedPluginContextV15)` from `src/webview.ts`. Users grant trusted access for the exact package release in each project. Declare `mobile` in `platforms` to enable these hooks on Android and iPhone. Use the existing sandboxed `CommunityPluginModuleV15` contract for declared commands, events, and panels.

### Live Bases views

Call `api.bases.registerView(id, { title, options, mount })`. Use a lowercase slug for the ID. In **Add view** or **Configure view**, the title appears under **Layout**. The saved `type` is `publisher.plugin:id`. Each option has an `id`, a `label`, a `type` of `text`, `number`, or `checkbox`, and a matching `default`. The host saves values in `pluginOptions`, keyed by the full view type. Defaults apply when a value is absent or has the wrong type.

Lode mounts the view inside its own element in an open `.base` file, an embedded file view, or an inline `base` block in Live Preview or Reading view. Use `context.subscribe` to receive a result when Lode evaluates the view and again when indexed rows or saved configuration change. A pending or invalid result is delivered as `null`. Read the snapshot's columns, count, indexing status, summaries, and effective options. `readRows(offset, limit)` pages through the filtered, sorted, grouped results in display order. It defaults to 100 rows and caps each page at 500. Row values follow the column order. Rows also carry group values, group summaries, and any cell errors. Use `context.open(path)` to open a project-relative result file in the host pane.

Use the mount's abort signal to stop work when it closes. Return a cleanup function for resources owned by that mount. Refreshing the surrounding Markdown can remount an embed. Unsubscribing removes the listener, and closing the mount aborts its snapshots and removes its listeners. If a contribution is removed, its saved view type and settings remain in YAML and Lode reports the view as unavailable.

### Formula and summary expressions

Call `api.bases.registerFormula(id, calculate)` with a synchronous function. It receives the evaluated arguments and can return finite numbers, strings, booleans, `null`, or nested lists of those values. Use the namespaced function in filters, calculated columns, or custom summaries. Summary expressions can pass their `values` list in the same way as a calculated column passes its properties. Lode recomputes results when formula registrations change. A missing or failing function surfaces as an evaluation error where the expression is used.

### Graph Explorer hooks

Install the official Visual Workspace plugin and enable it in the same project to see graph contributions.

`api.graph.registerNodeColor(id, color)` receives each visible note, attachment, or tag node and the optional local center ID. Return a six-digit hex color or `null` to keep the current color. Lode applies these styles on top of Color groups, in full contribution ID order. The last color returned for a node wins, and the graph's selection highlight takes precedence in the overview.

`api.graph.registerLayout(id, title, layout)` adds a choice under **Graph layout** in the project graph and local graph map. The callback receives filtered nodes with their default positions and sizes, their edges, and the optional local center ID. Return an array of `{ id, x, y }` in graph coordinates. Nodes without a valid position keep their default coordinates. Positions must be finite and between −10,000,000 and 10,000,000 on each axis. A failing layout uses the default positions.

These registrations return cleanup handles and belong to the active project and window. Lode removes them when the plugin unloads. Keep formula, color, and layout callbacks synchronous and fast because Lode evaluates them on the UI thread.

### Try the Data Views example

The [typed example](src/examples/data-views.ts) provides a `manifest` and a trusted `activate` entry point. Use the manifest in `manifest.json`, re-export `activate` from `src/webview.ts`, and use `export default {};` in `src/index.ts`. Build and install the package, then grant it trusted access in a disposable project. Add a note with a numeric `price` property and save this as a `.base` file.

```yaml
filters: 'price > 0'
formulas:
  sale: 'plugin["example.data-views/discounted"](price, 0.15)'
summaries:
  Sale average: 'plugin["example.data-views/discounted"](values.mean(), 0.15)'
views:
  - type: example.data-views:price-list
    name: Sale prices
    order: [formula.sale]
    summaries: {note.price: Sale average}
    pluginOptions:
      example.data-views:price-list:
        heading: This week
```

Embed the file with **Copy embed** or paste the YAML into a fenced `base` block. Edit a note's price and watch the list update. Change **List heading** in **Configure view** and save. Enable Visual Workspace and choose **Inventory columns** in the graph. Revoke the project grant to exercise removal of the view, formula, and graph hooks.

## OS jobs, external folders, credentials, and desktop launches

Use `CommunityPluginManifestV15` and `TrustedPluginContextV15` with `apiVersion: 15`. Declare `app:trusted` and each platform permission you use. Users enable these permissions individually under **Installed → Project access**. The corresponding property on the trusted context is optional. Check it before offering the feature and keep your sandboxed entry point on the `CommunityPluginModuleV15` contract. Declare `mobile` in `platforms` to activate the trusted entry point on phones.

| Capability | Permission and declaration | Platforms |
| --- | --- | --- |
| `api.backgroundJobs` | `jobs:os` and `backgroundTasks` | Windows |
| `api.externalFolders` | `folders:external` | Android and iPhone |
| `api.secrets` | `secrets:device` | Windows, macOS, Linux, Android, and iPhone |
| `api.cli` | `cli:hook` and `cliHooks` | Windows, macOS, and Linux |
| `api.protocol` | `protocol:global` and `protocolHandlers` | Windows, macOS, and Linux with the packaged `lode` scheme registered |

Each hook array contains up to 16 unique IDs of up to 48 characters. IDs use lowercase ASCII letters, digits, and hyphens and begin and end with a letter or digit. Register each declared callback from `activate`. Call the returned cleanup function to unregister one callback. Lode removes all registrations when the activation ends.

### Schedule an OS job

Register with `api.backgroundJobs.register(task, handler)`. Call `schedule(task, data, dueAt)` from a trusted control, where `dueAt` is Unix time in milliseconds and `data` is up to 16 KiB of JSON. Jobs can be scheduled 30 seconds to 30 days ahead. Lode asks for approval and returns a job ID or `null` on cancellation. Use `list()` to inspect the current release’s jobs for the project and `cancel(id)` to discard one. The project and release can have up to 32 pending jobs.

On Windows, Task Scheduler runs a one-shot task under the current signed-in user. The task opens or wakes Lode. If the workspace is empty, Lode can reopen the job’s approved project. If another project is active, the job waits for its own project to open. An enabled plugin can claim a due job once, and the callback receives `{ id, task, data, dueAt }`. An interruption after claiming the job requires scheduling again. Jobs expire seven days after their due time. Revoking project access or replacing the release prevents its callback from running. Use `jobs` for durable project jobs on other platforms or when opening Lode at the due time is unnecessary.

### Read a mobile external folder

Call `api.externalFolders.request()` from a user action to open the Android system picker or iPhone Files picker. It returns a folder handle or `null` on cancellation. `entries(path = '', offset = 0, limit = 100)` lists visible, unambiguous child names in pages of up to 200. `read(path)` returns up to 16 MiB as `Uint8Array`. Use relative paths with `/` separators. Call `close()` when finished. Access is read-only and lasts for the activation. Ask users to reselect the folder in a new session or if its provider revokes access.

### Store a plugin secret

`api.secrets.get(key)` returns the stored string or `null`. `set(key, value)` accepts 1–2048 UTF-8 bytes. `remove(key)` deletes the value. Use the same ID format as a hook. Lode uses Windows Credential Manager, Apple Keychain, the Linux desktop Secret Service, or Android Keystore-backed storage. The namespace includes the device profile, project, plugin ID, and exact release. Re-enter credentials on a new release. Keep values out of logs, settings, job data, URLs, and CLI arguments. A locked or unavailable credential store produces an error.

### Handle command-line and system links

Use `api.cli.register('import-item', handler)` with `cliHooks: ['import-item']` and call the installed desktop executable as shown below. Arguments after `--` go to the callback as strings. The limit is 32 arguments with up to 8192 UTF-8 bytes total. The process hands off to the GUI and the callback runs in the open approved project after confirmation.

```sh
lode --plugin-hook example.inbox import-item -- 'Meeting notes'
```

Use `api.protocol.register('import-item', handler)` with `protocolHandlers: ['import-item']` for system links such as `lode://plugin-global/example.inbox/import-item?title=Meeting%20notes`. The callback receives a `URL` after confirmation. Lode uses one OS-registered scheme and routes by plugin ID and action. The trusted `registerProtocolHandler` handles the `lode://plugin/…` route. Both new entry points can wait briefly while the user opens a project or the trusted entry point loads. Treat arguments and query values as untrusted input.

Test with a disposable project. Check dispatch with Lode open and after quitting. On Windows, schedule a short job and verify that its project can reopen and that cancellation prevents delivery. On Android and iPhone, choose a folder outside the project, read a file, close the handle, and test a fresh activation. Verify secret reads, updates, removal, and release isolation. Confirm that denied grants and safe mode prevent execution. The QuickJS package harness checks sandboxed hooks. Device and OS integration checks need the installed app.

## Editor transactions

Set `apiVersion: 15` and use `CommunityPluginManifestV15` and `CommunityPluginModuleV15`. Commands and panels can use the following editor APIs on desktop and on opted-in mobile platforms.

| Editor method | Permission and behavior |
| --- | --- |
| `editor.snapshot()` | `editor:read`. Returns `{ path, markdown, ranges, mainIndex }` for the Markdown editor at invocation, or `null` when there is no eligible editor. Limits are 256 KiB of UTF-8 text and 64 ranges. |
| `editor.applyTransaction(changes, selection?)` | `editor:write`. Applies 1–64 ordered, nonoverlapping replacements with up to 256 KiB of replacement text in one undo step. Pass `[]` with a selection to move the cursor or update selections without changing text. Rejects if the original editor, text, or selection changed before the request. |

Both methods use UTF-16 offsets in LF-normalized text. Pass changes as `{ from, to, insert }` in the original document. To set selections, pass `{ ranges, mainIndex }` with `{ anchor, head }` offsets in the resulting text and a zero-based primary range index. CodeMirror normalizes overlapping selections. Omit the selection to let CodeMirror map the current one through the edit.

To port a source integration, await `portEditor(context.editor)` from the bundled [porting helpers](sdk/porting.ts). Its synchronous reads, including `getCursor`, `getRange`, and `listSelections`, always use the invocation snapshot. Await writes such as `setValue`, `replaceRange`, or `setSelection`. `replaceSelection` replaces the primary selection and places the cursor after the replacement. Use `transaction({ changes, selections, mainIndex })` to combine text and selection updates. The adapter takes zero-based `{ line, ch }` positions, and the transaction’s selection positions refer to the resulting text. Combine multiple changes into one transaction; a second write based on the same snapshot can be stale.

Use `portVault` in commands, panels, and lifecycle hooks to port Markdown writes. `vault.process(file, transform)`, `vault.append(file, text)`, and `vault.modify(file, text)` read the current note before writing. Use `vault.process` for read-modify-write logic, or `vault.modify(file, expected, text)` when the replacement is based on an earlier read. The host checks the original text at write time. These writes need `vault:read` and `vault:modify` for the read-and-write workflow, plus `vault:background-write` in lifecycle hooks. Use `portApp` in commands and panels for file lookup, paged folder entries, metadata, backlinks, and existing panes. For file menus, use `workspace.getTargetFile()` for notes and attachments or `getTargetEntry()` to include folders and the project root. List the project root with `vault.listChildren()`; `vault.getRoot().path` is `""`. Both helpers use visible project-relative paths and the existing vault and layout grants. Use `portData` with `storage:project` for JSON project data.

## Dynamic commands, menus, dialogs, suggestions, and tabs

Set `apiVersion: 15`, declare `app:trusted`, and export `activate(api: TrustedPluginContextV15)` from `src/webview.ts`. Keep optional QuickJS hooks in `src/index.ts` on the `CommunityPluginModuleV15` contract. Approve the exact release in a disposable project. Add `mobile` to `platforms` to include Android and iPhone. Use a unique lowercase ID of up to 48 characters in each registration namespace. Each registration returns a cleanup function. Lode also disposes these registrations when the project closes, the package changes, or its grant is revoked.

### Commands and menus

Use `api.commands.register(id, { title, keywords?, available?, run })` for a command in the palette. Users can pin commands and assign shortcuts. `available(context)` runs synchronously. Return `true` to enable the command, `false` to disable it, an explanation to display on the disabled command, or `null` to hide it. Lode checks again before running the command. Call `api.commands.invalidate()` when availability depends on plugin state that changed outside the workspace. Use an inexpensive availability callback.

Use `api.menus.register(id, surface, context => items)` to build context menu actions when the user opens a menu. Return items with `label`, optional `disabled`, and `run(context)`. Return an empty array when no action applies. Supported surfaces are `note` (a note row), `editor`, `preview`, `folder`, `attachment`, `file-tree`, `file-tree-root`, `tab`, `custom-view`, and `status`. A tree row can have both its kind-specific actions and general `file-tree` actions.

The action context includes the surface, target kind and project-relative path, pane index, pane mode, and selection text where available. The tree root uses an empty path. Workspace targets without a file use `null`. Custom tabs supply their opaque `viewPath`. Menu callbacks receive the target captured when the menu opened.

### Settings and dialogs

Register `api.settingsPages.register(id, { title, mount })` to mount custom controls in the plugin’s **Installed → Settings** page. The mount context provides `signal`, `getValues()`, `update(patch)`, and `onChange(listener)`. Persist values with `update` using IDs and types from the manifest’s `settings` array. The patch preserves other profile settings and rejects unknown fields or invalid values. `api.settings` reads the latest profile settings for the activation. Changes refresh open settings pages and command availability. Closing the page aborts its mount signal and disconnects its settings subscriptions. Return cleanup for listeners or other resources the page owns.

Open a custom dialog with `await api.dialogs.open({ title, mount })` from a command, menu, view, or settings page. Render inside the container and use the mount context’s `close(result)` to return a JSON value. Escape, the close button, backdrop dismissal, and plugin deactivation resolve with `undefined`. A second custom dialog request also resolves with `undefined` while one is open. A settings page remains open under its custom dialog. Mark the preferred input with `autofocus` and give interactive elements accessible labels. Use `dialogs.suggest()` for a searchable list of labeled choices on desktop or mobile.

### Editor suggestions

Register `api.editor.registerSuggestions(id, provide)` to add suggestions in Source and Live Preview. The provider receives `path`, LF-normalized `markdown`, the current `line`, UTF-16 `lineStart` and `cursor`, `explicit`, and an abort `signal`. It can return a result immediately or asynchronously. Return `null` outside your trigger and stop async work when the signal aborts. The editor snapshot is limited to 256 KiB of UTF-8 text. Wiki links and slash commands use their own completions.

Return `{ from, to?, items }`. Use UTF-16 offsets on the cursor line, with `from <= cursor <= to`. Omit `to` to replace up to the cursor. Each item has a `label`, optional `detail`, and optional `insert` text. The host filters by the label and applies the accepted replacement as one undoable edit. Results from an obsolete document or unregistered provider cannot write to the editor. Verify typing, explicit completion, cancellation, and undo.

### View and pane lifecycle

Register a type with `api.workspace.registerViewType(id, { title, create })`. Open a new tab with `await api.workspace.createView(id, { pane?, state? })`. Each call creates a separate instance and returns its handle, or `null` when the tab could not open. The handle exposes `id`, the tab `path`, `signal`, `getState()`, `setState(data)`, `setTitle(title)`, `focus()`, and `close()`. Use `api.workspace.getViews(id?)` to find the plugin’s open instances across panes.

Lode calls `create(handle)` once per instance. Return `mount(container, signal)`, optional `onChange(state)`, and optional `onClose()`. The instance holds its state across tab switches and pane moves. Lode mounts the DOM when the tab is shown and aborts the mount signal and runs mount cleanup when the DOM is removed. The instance signal stays active until the tab closes, the view type unregisters, or the plugin deactivates. Instance shutdown aborts the mount and then calls `onClose()`. Open tabs and their state are session-local.

The view state includes `pane`, `selected`, `focused`, `visible`, `pinned`, `title`, and the plugin’s JSON `data`. Use `workspace.getPanes()` for a workspace snapshot and `workspace.onPaneChange(listener)` for the initial snapshot and subsequent layout, mode, tab, and focus changes. A pane index can change when the layout changes. Read the latest snapshot before targeting an index. Desktop plugins can use the pane methods, including `splitPane`, `focusPane`, `closePane`, `moveTab(handle.path, from, to)`, and `closeTab`. On mobile, use the pane snapshot, lifecycle subscription, and view handle to open, focus, and close tabs.

### Try the example

Copy [`src/examples/review-ui.ts`](src/examples/review-ui.ts) to `src/webview.ts` and change its SDK import to `../sdk/index`. Add `{ "id": "label", "label": "Review label", "type": "text", "default": "Review" }` to the manifest’s `settings` and keep `app:trusted` in `permissions`. Build and install the package. In the project, run **Review open note**, right-click a note in the file tree, and switch between two review tabs. On desktop, move one to another pane and close the pane. Open the plugin’s settings to change the label through its custom dialog, then type `@review-` in a note to try the editor suggestion. Verify that closing a tab and revoking project access clean up the view and registrations.

From the Lode host checkout, run `node --test scripts/check-plugin-ui-browser.mjs` to exercise the review example with desktop and mobile browser fixtures. Use the installed app to check platform-specific input and window behavior.

## Link resolution, vault events, and frontmatter

Set `apiVersion: 15` and use `CommunityPluginManifestV15` and `CommunityPluginModuleV15`. These methods are available to sandboxed commands, panels, and lifecycle hooks in the open project. Set `platforms` to `["desktop", "mobile"]` after testing on both.

| API | Project grant | Behavior |
| --- | --- | --- |
| `notes.resolveLink(sourcePath, target, wiki = true)` | `vault:read` | Pass a project note path and the destination text inside a link. Pass `""` as the source path to resolve from the project root without a source note. Uses Lode’s relative path, wiki name, and alias rules. Pass `false` for Markdown destinations. Returns `{ path, kind, fragment }` for a note or attachment, or `null` for a missing, ambiguous, or external target. A fragment-only link resolves to the source note if one was supplied. The fragment is decoded and may refer to a missing heading or block. Aliases may become available as indexing completes. |
| `notes.metadata(path)` | `vault:read` | Includes `positions` for the frontmatter boundary, outline headings, named blocks, links, and embeds. Every range is half-open and uses UTF-16 offsets in BOM-free, LF-normalized text. Links and embeds include their target, label, wiki flag, and resolved destination or `null`. For a standalone block ID, the range covers the referenced block. As with `notes.read`, an open note can expose its current draft. |
| `notes.readFrontmatter(path)` | `vault:read` | Returns `{ data, expected }`, with an empty mapping for a note without a recognized frontmatter block. Use `expected` as the original text for the update. |
| `notes.updateFrontmatter(path, expected, data)` | `vault:modify` | Writes the full mapping as one vault undo step. A changed note rejects the update. Lifecycle writes also require `vault:background-write`. |

The frontmatter mapping accepts string keys, nested maps and arrays, strings, booleans, null, finite numbers, and safe integers. Delete a key to remove it. Assign null to keep the key with a null value. Lode rejects malformed frontmatter, YAML tags, anchors and aliases, and keys or values outside the supported types. It preserves the Markdown body and existing BOM and line endings. YAML formatting can change when the mapping changes. Notes and resulting writes are limited to 256 KiB of UTF-8. Bridge responses are limited to 1 MiB.

`portApp(context).metadataCache.getFirstLinkpathDest(target, sourcePath)` adapts wiki lookup to an asynchronous file value. `getFileCache(file)` returns metadata and positions. Use `portApp(context).fileManager.processFrontMatter` in a command or panel, or `portFrontmatter(context.notes)` in a lifecycle hook. The callback receives a mutable mapping and runs once. The helper skips unchanged results and propagates callback errors and write conflicts.

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';
import { portApp, portFile } from '../sdk/porting';

export default {
  commands: {
    async review(context) {
      const { targetNote } = await context.workspace.getContext();
      if (!targetNote) return;
      const app = portApp(context);
      await app.fileManager.processFrontMatter(portFile(targetNote, 'note'), (data) => {
        data.review = { state: 'ready', checklist: ['links', 'properties'] };
        delete data.pendingReview;
      });
    },
  },
} satisfies CommunityPluginModuleV15;
```

Declare the event names you use in `manifest.json` with `vault:read`.

| Event | Payload |
| --- | --- |
| `vault-change` | `{ changes }` contains up to 32 committed `files.changes()` records in cursor order. Each record describes a create, modify, move, trash, restore, or delete for a note, attachment, or folder. It includes the path, kind, origin (`lode` or `disk`), cursor, and the previous path for a Lode move. Disk changes are detected by periodic snapshots, and an outside rename can appear as a create and a delete. |
| `note-cache-change` | `{ path, origin }` reports changed Markdown after a Lode save or an observed outside edit. Re-read metadata to refresh ranges, including after a body-only edit. Use `vault-change` to invalidate paths affected by creation, deletion, or relocation. |

Lifecycle delivery is best effort while the project is open. Resume from your last processed cursor with `files.changes(cursor)` if you need replay. Rebuild from the project if it returns `reset: true`. Handle `index-ready` when your results depend on the project index.

## Inline Markdown, serializers, and render hooks

Use `CommunityPluginManifestV15` to declare namespaced inline directives with Markdown bodies. The parser needs `editor:extensions`. A trusted WebView entry point uses `TrustedPluginContextV15` and needs `app:trusted` to serialize directives or mount render hooks. Add `mobile` to `platforms` after testing on Android and iPhone.

### Inline syntax and serializers

For a plugin with ID `example.review`, add this `markdownSyntax` entry to its manifest and set `apiVersion` to `15`.

```json
"markdownSyntax": [{ "id": "label", "style": "highlight", "body": "markdown" }]
```

Write `:example.review/label[**Review** [details](Details.md)]` in a note. The body is one line of up to 1,024 UTF-16 code units. In a Markdown body, brackets balance, `\[` and `\]` escape brackets, and links and other inline Markdown are parsed. Use `body: "literal"` or omit `body` to keep literal parsing. The declared style provides the default markup in Reading view, Live Preview, note embeds, and rendered document export.

Use `api.markdown.registerInlineSerializer(id, callback)` to customize an owned inline rule. The callback receives the full namespaced `name`, the source `text` inside the brackets, and the default `html`. Return HTML synchronously or return `null` for Lode’s default. Lode sanitizes the resulting HTML. The `registerSerializer` method handles owned block declarations and can be used with inline serializers in the same note.

### Render hooks and cleanup

`api.notes?.watchIndex(listener)` receives indexed Markdown and the list of project notes after changes. Where available, `api.notes.links?.(path, source)` resolves links and embeds in supplied Markdown against the current project. Use `api.notes.openAt(path, range)` to open a note at a UTF-16 range, optionally with an anchor for shifted text. The note reads, link inspection, and index require `vault:read`. Creating and updating notes use `vault:write` and `vault:modify`, respectively. Updates use the same original-text conflict check as sandboxed writes. `api.journal?.open(kind, date)` opens the project’s configured daily or weekly note.

Feature-detect two optional trusted v15 methods. Both require `vault:read`.

- `api.notes.recentChanges()` returns note events in cursor order from up to 1,024 retained project file changes. Optional `recordedAt` gives the observation time in Unix milliseconds. Disk changes may be coalesced. Filter for current paths and handle moves.
- `api.notes.registerLibrary({templates, commands, settings})` returns a cleanup function. Map Markdown paths relative to Templates to source strings. Optional commands have a title, a template path and an action of `insert` or `create`. Optional settings contain the text of a portable project settings file. Get user consent before loading a folder or applying preferences. One provider can register at a time. Calling again replaces its data. Local templates, named commands and the project's own settings file take priority. No notes are written by registration.

`api.notes?.watchTags(listener)` receives project tags and their matching note paths with `vault:read`. `api.markdown.parse?.(source)` returns Lode’s syntax tree and the Markdown body’s UTF-16 offset after frontmatter.

`api.editor.capture?.(pane)` captures Markdown and selections in an editable pane with `editor:read`. Call `capture.apply(changes, selection)` with `editor:write` to commit one undoable change. It returns false if the document or selections have changed.

`api.markdown.registerTaskEdit?.((source, marker, status, cycle) => changes)` extends a checkbox or status edit after a user action. Request `editor:extensions` and `editor:write`. Return ordered UTF-16 edits, or return `undefined` to let the host apply its basic checkbox behavior. Only **Cycle task status** supplies `cycle`; set `cycle.label` when returning edits for a custom state. Earlier API 15 builds omit this argument.

`api.codeMirror.registerCodeNavigation?.(resolve)` supplies Vim function motions inside fenced code. Request `app:trusted` and `editor:extensions`. The synchronous resolver receives the language label, fence body, cursor offset, motion kind, and count. Return a UTF-16 offset for jumps, a half-open range for text objects, or `undefined` when the request has no target. Lode applies the motion or edit through its Vim engine and removes the registration when the trusted plugin session ends.

Pass `{ extendedMotions: true }` to also supply function-end jumps and argument, comment, class, and block text objects. Pass `{ markdownMotions: true }` to enable Lode’s Markdown heading and section motions in the same editors. Custom non-recursive Vim mappings can bind directly to these motions by using their default keys as the destination.

`api.codeMirror.codeFences?.(state, from, to)` exposes the fence body and its offset map to editor extensions. Fence source excludes Markdown container prefixes. Use `documentOffset(offset, -1)` for exclusive range ends at segment boundaries. The optional fourth argument gives the Markdown parser a time budget in milliseconds. Without it, the helper uses the syntax tree already available in the editor state.

`api.onSettingsChange?.(listener)` observes project settings updates while the trusted plugin is active. Read `api.settings` for the initial values and use the cleanup function to unsubscribe early.

`api.markdown.registerRenderHook(surface, callback)` mounts on `reading`, `live-preview`, or `export`. The callback receives a DOM root and a context with `surface`, `scope`, `path`, `hostPath`, `fragment`, `depth`, and `signal`.

| Scope | When it mounts |
| --- | --- |
| `note` | The rendered Reading view or export root. |
| `widget` | A rendered Live Preview widget, such as a code block, asset, math expression, or formatted inline directive. |
| `embed` | Each resolved Markdown note embed, including repeated occurrences and nested embeds. `path` is the embedded note, `hostPath` is the outer note, `fragment` is the requested heading or block ID, and `depth` starts at 1. |

On Reading and Live Preview surfaces, each hook runs as its scope is hydrated, before nested note placeholders expand. Export hooks run on the detached export DOM after note embeds and assets are prepared. The export root can already contain nested scopes. Limit any DOM query to the intended scope. For an existing fenced code language, look for its `pre > code.language-*` element within the supplied scope.

Return a synchronous cleanup function for listeners, observers, DOM changes, and other per-mount state. Use `signal` to cancel asynchronous work initiated by the hook. Closing or rerendering a note, removing a widget, unregistering the hook, and deactivating the plugin abort the affected mounts and run cleanup once. Export captures synchronous DOM edits, then aborts and cleans up the mounts. The hook registration itself returns an unregister function.

```ts
import type { TrustedPluginContextV15 } from '../sdk/index';

export function activate(api: TrustedPluginContextV15) {
  api.markdown.registerInlineSerializer('label', ({ html }) => `<span class="review-label">${html}</span>`);

  for (const surface of ['reading', 'live-preview', 'export'] as const) {
    api.markdown.registerRenderHook(surface, (root, { scope, depth }) => {
      if (scope !== 'embed') return;
      root.dataset.reviewDepth = String(depth);
      return () => { delete root.dataset.reviewDepth; };
    });
  }
}
```

Try embedding a heading that itself embeds a block from a third note. Check the rendered markup in Reading view, move the cursor into the embed in Live Preview to reveal its source, and export the parent as HTML. Verify that each embed’s hook receives its own path and fragment and that switching views or revoking access runs cleanup.

## Project folder imports

Trusted import workflows can use `api.projectFiles` on desktop and mobile. Use `attachmentPaths?.()` for indexed attachment paths in a picker. Listing and bounded reads require `attachments:read`, and reading Markdown also requires `vault:read`. Creating folders requires `folders:write`, and importing files requires `attachments:write` plus `vault:write` for Markdown. Use `api.notes.merge` with a synchronous transform when background imports may update an existing note. It needs `vault:read`, `vault:write`, `vault:modify`, and `vault:background-write`. Both APIs honor the project activation lifetime. `api.conversion` offers the shared PDF, image OCR, HTML, and table converters.

To save edits to a regular attachment, pass its original `stat` result and a `Blob` to `api.projectFiles.replace`. This optional API 15 method needs `attachments:read` and `attachments:write`. It checks the original file's version, replaces it with the staged bytes, and returns a fresh `stat` result. On older hosts, use `importFile` to save an edited copy.
